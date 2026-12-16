"""Wrap the signed Direct app in an interactive Apple Installer package."""

import os
import plistlib
import re
import subprocess
import sys
import tempfile
from pathlib import Path

app, output = map(Path, sys.argv[1:])
info = plistlib.loads((app / 'Contents/Info.plist').read_bytes())
version = os.environ['ORCA_LOCAL_BUILD_VERSION']
if (app.name != 'Orca Direct.app' or info['CFBundleIdentifier'] != 'dev.orca.direct'
        or info['CFBundleShortVersionString'] != version
        or not re.fullmatch(r'\d+\.\d+\.\d+-local\.direct\.\d+', version)):
    raise SystemExit('Unexpected Orca Direct app or version')

with tempfile.TemporaryDirectory() as directory:
    work = Path(directory)
    root = work / 'root'
    root.mkdir()
    subprocess.run(['ditto', app, root / app.name], check=True)
    components = work / 'components.plist'
    components.write_bytes(plistlib.dumps([{
        'RootRelativeBundlePath': app.name,
        'BundleIsRelocatable': False,
        'BundleHasStrictIdentifier': True,
        'BundleIsVersionChecked': True,
        'BundleOverwriteAction': 'upgrade',
    }]))
    scripts = work / 'scripts'
    scripts.mkdir()
    preinstall = scripts / 'preinstall'
    preinstall.write_bytes(Path(__file__).with_name('direct-preinstall.sh').read_bytes())
    preinstall.chmod(0o755)
    subprocess.run([
        'pkgbuild', '--root', root, '--component-plist', components, '--scripts', scripts,
        '--identifier', 'dev.orca.direct', '--version', version.replace('-local.direct.', '.'),
        '--install-location', '/Applications', work / 'Direct.pkg',
    ], check=True)
    distribution = work / 'Distribution.xml'
    distribution.write_text('''<installer-gui-script minSpecVersion="2">
    <title>Orca Direct</title>
    <options customize="never" require-scripts="false" hostArchitectures="arm64"/>
    <domains enable_anywhere="false" enable_currentUserHome="true" enable_localSystem="true"/>
    <choices-outline><line choice="app"/></choices-outline>
    <choice id="app" title="Orca Direct" visible="false"><pkg-ref id="dev.orca.direct"/></choice>
    <pkg-ref id="dev.orca.direct" onConclusion="none">Direct.pkg</pkg-ref>
</installer-gui-script>
''', encoding='utf-8')
    subprocess.run(['productbuild', '--distribution', distribution, '--package-path', work, output], check=True)
    check = work / 'check'
    subprocess.run(['pkgutil', '--expand-full', output, check], check=True)
    installed_hook = check / 'Direct.pkg/Scripts/preinstall'
    if installed_hook.read_bytes() != preinstall.read_bytes() or not os.access(installed_hook, os.X_OK):
        raise SystemExit('Missing or changed Direct preinstall guard')
    subprocess.run(['codesign', '--verify', '--deep', '--strict', check / 'Direct.pkg/Payload' / app.name], check=True)
