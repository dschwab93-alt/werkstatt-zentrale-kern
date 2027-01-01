"""Ersteller-3MF: Herkunft und Druckwerte lesen, ohne fremde Drucker-/Filament-Einstellungen öffnen."""
import hashlib
import json
import re
import subprocess
import zipfile
from pathlib import Path

# Nur Werte, die das Teil beschreiben. Drucker, G-Code, Temperaturen, Filament, Tempo,
# Beschleunigung und Linienbreiten bleiben immer bei des Nutzers Profil.
DRUCKWERTE = set("""layer_height initial_layer_print_height wall_loops wall_generator wall_sequence
detect_thin_wall only_one_wall_top only_one_wall_first_layer top_shell_layers top_shell_thickness
bottom_shell_layers bottom_shell_thickness top_surface_pattern bottom_surface_pattern internal_solid_infill_pattern
sparse_infill_density sparse_infill_pattern infill_direction infill_wall_overlap infill_combination
seam_position seam_gap enable_support support_type support_style support_threshold_angle
support_on_build_plate_only support_top_z_distance support_bottom_z_distance support_interface_top_layers
support_interface_bottom_layers support_interface_spacing support_interface_pattern support_base_pattern
support_base_pattern_spacing support_object_xy_distance brim_type brim_width brim_object_gap skirt_loops
raft_layers ironing_type ironing_pattern ironing_spacing elefant_foot_compensation xy_hole_compensation
xy_contour_compensation spiral_mode fuzzy_skin fuzzy_skin_thickness fuzzy_skin_point_distance
detect_overhang_wall print_sequence""".split())
# Angaben zum Aufbau eines Objekts in model_settings.config, die bleiben müssen
AUFBAU = {"name", "extruder", "matrix"}
WEG = ("Metadata/project_settings.config", "Metadata/slice_info.config", "Metadata/custom_gcode_per_layer.xml")


def angaben(datei):
    """Titel, Ersteller und Lizenz aus den Metadaten der 3MF."""
    try:
        with zipfile.ZipFile(datei) as z, z.open("3D/3dmodel.model") as f:
            kopf = f.read(200_000).decode("utf-8", "ignore")
    except (KeyError, zipfile.BadZipFile, OSError):
        return {}
    meta = dict(re.findall(r'<metadata name="(\w+)"[^>]*>([^<]{1,300})<', kopf))
    paare = {"titel": meta.get("Title"), "ersteller": meta.get("Designer"), "lizenz": meta.get("License")}
    return {k: v.strip() for k, v in paare.items() if v and v.strip()}


def analyse(datei):
    """Für welchen Drucker und mit welchen Werten die 3MF gespeichert wurde (in einer Zeile)."""
    try:
        with zipfile.ZipFile(datei) as z:
            cfg = json.loads(z.read("Metadata/project_settings.config"))
    except (KeyError, ValueError, zipfile.BadZipFile, OSError):
        return ""
    def eins(k):
        v = cfg.get(k)
        return ", ".join(dict.fromkeys(map(str, v))) if isinstance(v, list) else str(v or "")
    teile = [("Gemacht für", "printer_model"), ("Schicht", "layer_height"), ("Wände", "wall_loops"),
             ("Füllung", "sparse_infill_density"), ("Material", "filament_type")]
    return " · ".join(f"{n} {eins(k)}" for n, k in teile if eins(k))


def werte(datei):
    """Vom Ersteller geänderte Druckwerte (nur die aus der erlaubten Liste)."""
    if Path(datei).suffix.lower() != ".3mf":
        return {}
    with zipfile.ZipFile(datei) as z:
        if "Metadata/project_settings.config" not in z.namelist():
            return {}
        cfg = json.loads(z.read("Metadata/project_settings.config"))
    geaendert = cfg.get("different_settings_to_system") or [""]
    return {k: cfg[k] for k in geaendert[0].split(";") if k in DRUCKWERTE and k in cfg}


def nur_geometrie(datei, ziel, mit_objektwerten):
    """Kopie ohne fremde Einstellungen; je Objekt bleiben höchstens erlaubte Druckwerte."""
    erlaubt = AUFBAU | (DRUCKWERTE if mit_objektwerten else set())

    def filtern(m):
        k = m[1]
        return m[0] if k in erlaubt or k.startswith("source_") else ""

    with zipfile.ZipFile(datei) as alt, zipfile.ZipFile(ziel, "w", zipfile.ZIP_DEFLATED) as neu:
        for n in alt.namelist():
            if n in WEG or re.match(r"Metadata/(process|filament|machine)_settings_\d+\.config$", n):
                continue
            inhalt = alt.read(n)
            if n == "Metadata/model_settings.config":
                text = inhalt.decode("utf-8")
                # nur innerhalb von <object> filtern, Plattenangaben bleiben
                text = re.sub(r"<object .*?</object>", lambda o: re.sub(
                    r'[ \t]*<metadata key="([^"]+)" value="[^"]*"\s*/>\r?\n?', filtern, o[0]), text, flags=re.S)
                inhalt = text.encode("utf-8")
            neu.writestr(n, inhalt)
    return ziel


def _laeuft(daten):
    r = subprocess.run(["powershell", "-NoProfile", "-Command",
                        "Get-CimInstance Win32_Process -Filter \"name='orca-slicer.exe'\" | % CommandLine"],
                       capture_output=True, text=True, errors="ignore", creationflags=subprocess.CREATE_NO_WINDOW)
    return str(daten).lower().replace("/", "\\") in r.stdout.lower().replace("/", "\\")


def _conf(daten):
    roh = (daten / "OrcaSlicer.conf").read_text(encoding="utf-8")
    return json.JSONDecoder().raw_decode(roh[:roh.rfind("}") + 1])[0]


def _ausgeschrieben(nutzer, name, tiefe=0):
    """Eigenes Profil samt eigener Eltern zusammenführen; Orca findet beim Laden nur System-Eltern."""
    datei = nutzer / f"{name}.json"
    if not datei.exists() or tiefe > 8:
        return None
    werte_ = json.loads(datei.read_text(encoding="utf-8"))
    eltern = werte_.get("inherits")
    oben = eltern and _ausgeschrieben(nutzer, eltern, tiefe + 1)
    return {**oben, **werte_, "inherits": oben.get("inherits", "")} if oben else werte_


def preset(daten, name, neu_werte):
    """Legt „Ersteller - <name>“ auf Basis des gewählten Prozessprofils an und wählt es vor."""
    if _laeuft(daten):
        raise ValueError(f"Orca {daten.name} läuft schon – Fenster schließen und erneut klicken")
    conf = _conf(daten)
    drucker = conf["presets"]["machine"]
    eintrag = next((e for e in conf.get("orca_presets", []) if e.get("machine") == drucker), None)
    basis = eintrag and eintrag.get("process")
    if not basis:
        raise ValueError(f"In Orca {daten.name} ist für {drucker} noch kein Prozessprofil gewählt")
    nutzer = daten / "user" / (conf.get("app", {}).get("preset_folder") or "default") / "process"
    if basis.startswith("Ersteller - "):  # nie Ersteller auf Ersteller stapeln
        basis = json.loads((nutzer / f"{basis}.json").read_text(encoding="utf-8"))["ersteller_basis"]
    daten_neu = _ausgeschrieben(nutzer, basis) or {"inherits": basis, "version": "2.5.0.0", "type": "process"}
    titel = "Ersteller - " + re.sub(r'[<>:"/\\|?*%]+', " ", name).strip()[:60]
    daten_neu.update(neu_werte)
    daten_neu.update({"name": titel, "print_settings_id": titel, "from": "User", "ersteller_basis": basis})
    nutzer.mkdir(parents=True, exist_ok=True)
    (nutzer / f"{titel}.json").write_text(json.dumps(daten_neu, ensure_ascii=False, indent=4), encoding="utf-8")
    eintrag["process"] = titel
    waehlen(daten, conf)
    return titel, basis


def zurueck(daten):
    """Nach einem Ersteller-Druck wieder das eigene Profil vorwählen."""
    conf = _conf(daten)
    drucker = conf["presets"]["machine"]
    eintrag = next((e for e in conf.get("orca_presets", []) if e.get("machine") == drucker), None)
    if not eintrag or not str(eintrag.get("process", "")).startswith("Ersteller - ") or _laeuft(daten):
        return
    ordner = daten / "user" / (conf.get("app", {}).get("preset_folder") or "default") / "process"
    datei = ordner / f"{eintrag['process']}.json"
    if datei.exists():
        eintrag["process"] = json.loads(datei.read_text(encoding="utf-8")).get("ersteller_basis", eintrag["process"])
        waehlen(daten, conf)


def waehlen(daten, conf):
    """OrcaSlicer.conf mit Prüfsumme schreiben (nur bei geschlossenem Orca), vorher sichern."""
    datei = daten / "OrcaSlicer.conf"
    datei.with_name("OrcaSlicer.conf.zentrale.bak").write_bytes(datei.read_bytes())
    text = json.dumps(conf, indent=4, ensure_ascii=False).rstrip()
    md5 = hashlib.md5(text.encode("utf-8")).hexdigest().upper()
    datei.write_bytes((text + "\n# MD5 checksum " + md5 + "\n").replace("\n", "\r\n").encode("utf-8"))
