import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
const d=await io.read(process.argv[2]);
const rules=[
 ['badge',/^(lion\d?|texxte.*|peugeot|gti|_9|gti_02:gti|fond_gti|fond_205|fond)$/],
 ['paint',/^(carosserie1|portiere|capot1|aile_ar1?|polySurface1|bouclier_avant|bouclier_arriere|retr1?)$/],
 ['tyre',/^(gti_02:)?pneu$/],
 ['rim',/^(gti_02:)?jante$|^cache_jante\d?$/],
 ['caliper',/^(gti_02:)?etrier_frein$/],
 ['disc',/^(gti_02:)?disque$|^(gti_02:)?(essieu|amortisseur)$/],
];
const cache=new Map();
for(const n of d.getRoot().listNodes()){const m=n.getMesh(); if(!m) continue; let nm=n.getName(), p=n; while(/^(defaultMaterial|Object_\d+)?$/.test(nm)&&p.getParentNode()){p=p.getParentNode();nm=p.getName();}
 const r=rules.find(([,re])=>re.test(nm)); if(!r) continue;
 for(const pr of m.listPrimitives()){const o=pr.getMaterial(); const k=r[0]+'@'+o.getName(); let c=cache.get(k); if(!c){c=o.clone().setName(k); cache.set(k,c);} pr.setMaterial(c);}
}
await io.write(process.argv[3],d);
