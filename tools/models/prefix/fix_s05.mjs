import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
const d=await io.read(process.argv[2]);

const tf=(M,v)=>[M[0]*v[0]+M[4]*v[1]+M[8]*v[2]+M[12],M[1]*v[0]+M[5]*v[1]+M[9]*v[2]+M[13],M[2]*v[0]+M[6]*v[1]+M[10]*v[2]+M[14]];
const centre=(node)=>{const mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];const rec=(n)=>{const m=n.getMesh();if(m){const M=n.getWorldMatrix();for(const pr of m.listPrimitives()){const P=pr.getAttribute('POSITION');const st=Math.max(1,Math.floor(P.getCount()/300));for(let i=0;i<P.getCount();i+=st){const w=tf(M,P.getElement(i,[]));for(let k=0;k<3;k++){mn[k]=Math.min(mn[k],w[k]);mx[k]=Math.max(mx[k],w[k]);}}}}n.listChildren().forEach(rec);};rec(node);return mn.map((v,k)=>(v+mx[k])/2);};
for(const n of d.getRoot().listNodes()) if(/^Tire_F[ID]$/.test(n.getName())){
 // wheel centre from the tyre mesh only
 const before=centre(n); n.setRotation([0,0,0,1]); const after=centre(n);
 const dw=[before[0]-after[0],before[1]-after[1],before[2]-after[2]];
 const P=n.getParentNode(); const W=P?P.getWorldMatrix():[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
 // invert linear part of W
 const a=W[0],b=W[4],c=W[8],d2=W[1],e=W[5],f=W[9],g=W[2],h=W[6],i=W[10];
 const det=a*(e*i-f*h)-b*(d2*i-f*g)+c*(d2*h-e*g);
 const inv=[(e*i-f*h)/det,(c*h-b*i)/det,(b*f-c*e)/det,(f*g-d2*i)/det,(a*i-c*g)/det,(c*d2-a*f)/det,(d2*h-e*g)/det,(b*g-a*h)/det,(a*e-b*d2)/det];
 const dl=[inv[0]*dw[0]+inv[1]*dw[1]+inv[2]*dw[2],inv[3]*dw[0]+inv[4]*dw[1]+inv[5]*dw[2],inv[6]*dw[0]+inv[7]*dw[1]+inv[8]*dw[2]];
 const T=n.getTranslation(); n.setTranslation([T[0]+dl[0],T[1]+dl[1],T[2]+dl[2]]);
 console.log(n.getName(),'shift',dw.map(v=>v.toFixed(3)));
}
const rules=[['tyre',/^Tire_/],['brake',/^(Break_|Braek_)/],['rim',/^Rin_/]];
const cache=new Map();
for(const n of d.getRoot().listNodes()){const m=n.getMesh(); if(!m) continue; const chain=[];let p=n;while(p){chain.push(p.getName());p=p.getParentNode();}
 let r=null; for(const c of chain){r=rules.find(([,re])=>re.test(c)); if(r) break;} if(!r) continue;
 for(const pr of m.listPrimitives()){const o=pr.getMaterial(); const k=r[0]+'@'+o.getName(); let c=cache.get(k); if(!c){c=o.clone().setName(k); cache.set(k,c);} pr.setMaterial(c);}
}
await io.write(process.argv[3],d);
