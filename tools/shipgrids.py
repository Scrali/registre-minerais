# Génère shipgrids.js (grilles de soute des vaisseaux) depuis l'API Star Citizen Wiki.
# Usage : python3 tools/shipgrids.py   (à relancer après une grosse mise à jour du jeu)
# 1. liste des véhicules (api/v2/vehicles) ; 2. détail avec les emplacements (include=ports) de ceux qui ont une soute ;
# 3. grilles exactes par emplacement nommé (avant/arrière, gauche/droite, casiers), positions déduites de ces noms.
import json, re, datetime, os, urllib.request, glob
API = "https://api.star-citizen.wiki/api/v2/vehicles"
CACHE = os.path.join(os.path.dirname(__file__), ".shipcache")
OUT = os.path.join(os.path.dirname(__file__), "..", "shipgrids.js")
def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "registre-minerais"}), timeout=60) as r:
        return json.load(r)
def fetch():
    os.makedirs(os.path.join(CACHE, "ports"), exist_ok=True)
    page, slugs = 1, []
    while True:
        d = get(f"{API}?limit=50&page={page}")
        slugs += [v["slug"] for v in d["data"] if v.get("cargo_grids") and (v.get("cargo_capacity") or 0) >= 2]
        if page >= d["meta"]["last_page"]: break
        page += 1
    for sl in slugs:
        f = os.path.join(CACHE, "ports", sl + ".json")
        if not os.path.exists(f): json.dump(get(f"{API}/{sl}?include=ports"), open(f, "w"))
fetch()
os.chdir(CACHE)
TOK={'left':('s',-1),'l':('s',-1),'right':('s',1),'r':('s',1),'nose':('z',3),'front':('z',2),'mid':('z',1),'middle':('z',0),'center':('z',0),'centre':('z',0),'main':('z',0),'rear':('z',-1),'tail':('z',-2),'secure':('k',1),'small':None,'large':None,'hold':None,'cargogrid':None,'cargo':None,'grid':None,'hardpoint':None}
FR={(-1,):'gauche',(1,):'droite'}
def layout(names):
  cells=[]
  for n in names:
    t=[x for x in re.split(r'[_\W]+',n.lower()) if x]
    s=0;z=0;k=0;zs=False
    for x in t:
      if x not in TOK: return None
      v=TOK[x]
      if not v: continue
      if v[0]=='s': s=v[1]
      elif v[0]=='z':
        if x=='middle' and 'front' in t or 'rear' in t and x=='middle': continue
        z=v[1]; zs=True
      else: k=1
    lab=[]
    if k: lab.append('Casier')
    lab.append({3:'nez',2:'avant',1:'milieu',0:'',-1:'arrière',-2:'queue'}[z] if zs else '')
    if s: lab.append('gauche' if s<0 else 'droite')
    if 'middle' in t and k: lab.append('milieu')
    cells.append((s,z,k,' '.join(x for x in lab if x).strip() or 'Principale'))
  # au moins une information de position, sinon pas de disposition
  if all(c[0]==0 and c[1]==0 for c in cells): return None
  return cells
best={}; stats=[0,0]
for f in sorted(glob.glob('ports/*.json')):
  d=json.load(open(f))['data']; cn=d.get('class_name',''); cap=d.get('cargo_capacity') or 0; g=d.get('cargo_grids') or []
  if not g or cap<2: continue
  if re.search(r'display|test|_ai_|unmanned|template|tutorial|fleetweek|collector|bis29|exec_|citizencon|temp_|boarded|_fw_|_tsg|pirate|renegade|showdown',cn,re.I): continue
  name=re.sub(r'^(MISC|RSI|Drake|Anvil|Aegis)\s+','',d['name']).strip()
  # Grilles montées sur des emplacements nommés (taille exacte de chaque emplacement), sinon liste brute.
  mounted=[]
  def walk(p):
    e=p.get('equipped_item') or {}; cg=e.get('cargo_grid') if isinstance(e,dict) else None
    if cg and cg.get('scu'): mounted.append((p.get('name','').replace('hardpoint_',''), [round(cg[k]/1.25) for k in ('width','height','length')]+[int(cg.get('max_scu_box') or 32)]))
    for c in p.get('ports') or []: walk(c)
  for p in d.get('ports') or []: walk(p)
  raw=[[round(x[k]/1.25) for k in ('width','height','length')]+[int(x.get('max_scu_box') or 32)] for x in g]
  vol=lambda gg: sum(q[0]*q[1]*q[2] for q in gg)
  if mounted and vol([m[1] for m in mounted])==vol(raw):
    grids=[m[1] for m in mounted]; names=[m[0] for m in mounted]
  else:
    grids=raw; names=[]
  ship={'n':name,'cap':cap,'g':grids}
  cells=layout(names) if names else None
  if cells:
      main=[i for i,c in enumerate(cells) if not c[2]]; lock=[i for i,c in enumerate(cells) if c[2]]
      ranks=sorted({cells[i][1] for i in main},reverse=True); pos=[None]*len(grids)
      colw={s:max([sum(grids[i][0]+1 for i in main if cells[i][0]==s and cells[i][1]==r)-1 for r in ranks] or [0]) for s in (-1,0,1)}
      colw={s:max(0,v) for s,v in colw.items()}
      xs={0:-colw[0]/2, -1:-colw[0]/2-2-colw[-1], 1:colw[0]/2+2}
      zc=0
      for r in ranks:
        band=[i for i in main if cells[i][1]==r]; L=max(grids[i][2] for i in band)
        for s in (-1,0,1):
          col=[i for i in band if cells[i][0]==s]; off=0
          for i in col:
            pos[i]=[round(xs[s]+off,2), round(zc-grids[i][2],2), cells[i][3]]; off+=grids[i][0]+1
        zc-=L+2
      lx=max([p[0]+grids[i][0] for i,p in enumerate(pos) if p] or [0]) + 3; lz=0
      for i in lock:
        pos[i]=[round(lx,2), round(lz-grids[i][2],2), cells[i][3], 1]; lz-=grids[i][2]+1
      ship['p']=pos; stats[0]+=1
  else: stats[1]+=1
  if name in best and best[name]['cap']>=cap: continue
  best[name]=ship
ships=sorted(best.values(),key=lambda s:(s['cap'],s['n']))
for s in ships:
  if 'p' in s and s['cap']>=40: print(s['n'], s['cap'], [(g, p) for g,p in zip(s['g'],s['p'])])
js="// Grilles de soute des vaisseaux (API Star Citizen Wiki, api.star-citizen.wiki/api/v2/vehicles, relevé du %s).\n// g : grilles [largeur, hauteur, longueur, plus grande caisse acceptée en SCU] en cases de 1 SCU (cube de 1,25 m) ; cap : capacité (SCU).\n// p (quand les noms des emplacements le permettent) : [x, z, nom, casier?] de chaque grille, l'avant du vaisseau vers z = 0.\n// Fichier généré : à refaire après une grosse mise à jour du jeu.\nwindow.SHIP_GRIDS = %s;\n"%(datetime.date.today().isoformat(), json.dumps(ships,ensure_ascii=False,separators=(',',':')))
open(OUT,'w').write(js)
print(len(ships),'placés',sum('p' in s for s in ships))
