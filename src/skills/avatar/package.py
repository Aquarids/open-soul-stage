import base64
import io
import json
import math
import sys
import zipfile

def check(condition):
    if not condition:
        raise ValueError('invalid Live2D package')

def safe(path):
    return (isinstance(path, str) and path and len(path) <= 350
            and not any(c in path for c in ('\\', ':', '?', '#', '%', '\x00'))
            and not any(s in ('', '.', '..') for s in path.split('/')))

packing = sys.argv[1:] == ["pack"]
if packing:
    payload = json.load(sys.stdin.buffer)
    check(isinstance(payload["files"], dict) and len(payload["files"]) < 1024)
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED, compresslevel=2) as dst:
        for path, data in payload["files"].items():
            check(safe(path))
            dst.writestr(path, base64.b64decode(data,validate=True))
    buffer.seek(0)
else:
    buffer = io.BytesIO(sys.stdin.buffer.read())
archive = zipfile.ZipFile(buffer)
members = {}
total = 0
for entry in archive.infolist():
    if entry.is_dir() or entry.filename.startswith('__MACOSX/'):
        continue
    check(safe(entry.filename) and entry.filename not in members)
    total += entry.file_size
    check(total <= 100*1024*1024 and len(members)<1024)
    members[entry.filename] = entry
models = [path for path in members if path.endswith('.model3.json')]
check(len(models)==1)
entry = models[0]
folder = entry[:-len(entry.split('/')[-1])]
files = {}
def include(path):
    check(safe(path) and folder+path in members)
    if path not in files:
        raw=archive.read(members[folder+path])
        check(len(raw)>0)
        files[path]=raw
    return files[path]

model=json.loads(include(entry[len(folder):]).decode('utf-8-sig'))
check(model['Version']==3)
if model.get("SoulStage")=={"version":1,"rig":"dance.json","texture":"dance.png"}:
    rig=json.loads(include('dance.json'))
    check(rig.get("version")==1 and isinstance(rig.get('a'),dict) and isinstance(rig.get('sprite'),dict))
    keys = ['neck','waist','mouth']
    layers = ['torso','neck','head','skirt','mouth']
    for side in ('L','R'):
        keys.extend(k+side for k in ('eye','shoulder','elbow','wrist','hip','knee','ankle'))
        layers.extend(k+side for k in ('upper','fore','hand','thigh','calf','shoe','eye','iris','lid','joint','shoulderCap','hipCap','elbowCap'))
    for k in keys:
        coords=rig['a'][k]
        check(len(coords)==2 and all(math.isfinite(v) and 0<v<=1536 for v in coords))
    for k in ("mouthSmile","mouthOpen","mouthHush","paw","point","hairBack","hairL","hairR","fringe","tail","accessory","pupilL","pupilR"):
        if k in rig["sprite"]: layers.append(k)
    if 'features' in rig['a']:
        marks=rig['a']['features']
        check(isinstance(marks,dict) and set(marks)==set('eyeL eyeR browL browR nose mouth cornerL cornerR cheekL cheekR jawL jawR chin outerL innerL innerR outerR upperL upperR lowerL lowerR'.split()))
        for point in marks.values(): check(len(point)==2 and all(math.isfinite(v) and 0<=v<=1536 for v in point))
    if folder+'face.png' in members:
        check(include('face.png').startswith(b'\x89PNG\r\n\x1a\n'))
    if rig.get("faceVersion")==1:
        check('features' in rig['a'])
        layers.extend(["nose","browL","browR","fringe"])
    if folder+'mouths.png' in members:
        check(include('mouths.png').startswith(b'\x89PNG\r\n\x1a\n'))
    if folder+'poses.png' in members:
        check(include('poses.png').startswith(b'\x89PNG\r\n\x1a\n'))
    for k in layers:
        x,y,w,h,left,top=rig['sprite'][k]
        check(all(isinstance(v,int) and 0<=v<=2048 for v in (x,y,w,h,left,top)))
        check(w>0 and h>0 and x+w<=2048 and y+h<=2048)
    if folder+'landmarks.png' in members:
        check(include('landmarks.png').startswith(b'\x89PNG\r\n\x1a\n'))
    atlas=include('dance.png')
    check(atlas.startswith(b'\x89PNG\r\n\x1a\n') and atlas[16:24]==bytes.fromhex('0000080000000800'))
else:
    model.pop("SoulStage",None)
refs=model['FileReferences']
moc=include(refs['Moc'])
check(moc.startswith(b'MOC3') and len(moc)>128)
check(isinstance(refs['Textures'],list) and refs['Textures'])
for path in refs['Textures']:
    check(include(path).startswith(b'\x89PNG\r\n\x1a\n'))
for key in ['Physics','Pose','UserData','DisplayInfo']:
    if refs.get(key): json.loads(include(refs[key]))
for item in refs.get('Expressions',[]): json.loads(include(item['File']))
for group in refs.get('Motions',{}).values():
    for motion in group:
        json.loads(include(motion['File']))
        if motion.get('Sound'): include(motion['Sound'])
for k in list(refs):
    if k not in ['Moc','Textures','Physics','Pose','UserData','DisplayInfo','Expressions','Motions']:
        del refs[k]
files[entry[len(folder):]]=json.dumps(model,ensure_ascii=False).encode()
if packing:
    check(not folder and entry == payload["entry"] and set(files) == set(members))
    check(not set(files).intersection({"poses.png","face.png","landmarks.png","mouths.png"}))
    sys.stdout.buffer.write(buffer.getvalue())
else:
    json.dump({'entry':entry[len(folder):],'files':{p:base64.b64encode(b).decode() for p,b in files.items()}},sys.stdout)
