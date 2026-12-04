import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
const d=await io.read(process.argv[2]);
for(const n of d.getRoot().listNodes()) if(/^Empty/.test(n.getName())) n.setRotation([0,0,0,1]);
await io.write(process.argv[3],d);
