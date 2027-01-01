from pathlib import Path
import hashlib, base64, re
root=Path(__file__).resolve().parent.parent
out=Path(__file__).resolve().parent/'dist'
out.mkdir(exist_ok=True)
prototypes=['wms-reservation','wes-dispatch','wcs-simulator','integration-envelope']
def adapt(p):
    s=p.read_text()
    s=re.sub(r'^import .*?;\n','',s,flags=re.M)
    s=s.replace('export function ','function ').replace('Buffer.byteLength(payload)','new TextEncoder().encode(payload).length')
    return s
engine='const randomUUID=()=>crypto.randomUUID();\n'+'\n'.join(adapt(root/'prototypes'/f'{name}.mjs') for name in prototypes)+'\n'+adapt(root/'demo'/'engine.mjs')
app=(root/'demo'/'app.mjs').read_text()
app=app.replace("let state,token,current='Control Tower',principal;", """let state,current=({wms:'WMS',wes:'WES',wcs:'WCS',hub:'Intégration',tms:'Cargo Express',controltower:'Control Tower',suite:'Control Tower'})[location.hostname.split('.')[0]]||'Control Tower';
const principal={tenantId:'synthetic',siteId:'casablanca-demo',role:'manager'};
const demo=createDemo(principal);
demo.execute(principal,'receive',{sku:'POMME-01',lot:'DEMO-A',location:'A-01',quantity:120},'seed-1');
demo.execute(principal,'receive',{sku:'ORANGE-02',lot:'DEMO-B',location:'B-02',quantity:85},'seed-2');""")
start=app.index("const r=await fetch('/api/command'")
end=app.index("render();$('notice')",start)
app=app[:start]+"demo.execute(principal,action,input,randomUUID());state=demo.view(principal);"+app[end:]
start=app.index("try{const r=await fetch('/api/state')")
app=app[:start]+"state=demo.view(principal);render();\n"
assert "fetch(" not in app and "node:" not in engine and "Buffer." not in engine
script=engine+'\n'+app
css=(root/'demo'/'style.css').read_text()
css+='\n.demo-warning{background:#fffae9;border:1px solid #edcf83;border-radius:10px;padding:12px 16px;margin-bottom:18px;color:#714d03}.demo-warning strong{display:block}.reset-demo{margin-top:10px;color:#d7e7f7;border:1px solid #8ca7be;background:transparent;padding:10px;border-radius:8px;cursor:pointer}table{font-size:13px;overflow-wrap:anywhere}'
html=(root/'demo'/'index.html').read_text()
html=html.replace('<link rel="stylesheet" href="/style.css"><script type="module" src="/app.mjs"></script>', '<style>'+css+'</style>')
html=html.replace('Simulation locale','Démo publique · données fictives').replace('Environnement isolé<br>Données fictives · WCS simulé','Démo isolée dans cet onglet<br>Données fictives · WCS simulé')
html=html.replace('<section id="metrics"', '<div class="demo-warning"><strong>Démonstration — aucune connexion aux systèmes réels.</strong> Utiliser uniquement des données fictives. Les opérations sont simulées dans cet onglet et effacées au rechargement. Aucun mouvement réel, aucune commande d’équipement, aucune facture.</div><section id="metrics"')
html=html.replace('</body>','<script type="module">'+script+'</script></body>')
# Disallow external connections, navigation forms, or external resources.
hashv=lambda s:base64.b64encode(hashlib.sha256(s.encode()).digest()).decode()
policy=f"default-src 'none'; script-src 'sha256-{hashv(script)}'; style-src 'sha256-{hashv(css)}'; connect-src 'none'; img-src 'none'; base-uri 'none'; form-action 'none'"
html=html.replace('<meta charset="utf-8">','<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+policy+'"><meta name="robots" content="noindex,nofollow">')
(out/'index.html').write_text(html)
(out/'engine.mjs').write_text(engine+'\nexport {createDemo};\n')
(out/'script.mjs').write_text(script)
