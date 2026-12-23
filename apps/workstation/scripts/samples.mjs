// The example projects that come with XenCore: {name, description, events, knots, instruments?, wire}.
import {readFile} from 'node:fs/promises';
const read=name=>readFile(new URL(import.meta.resolve('xencore/samples/'+name)),'utf8');
export const samples=await Promise.all(JSON.parse(await read('index.json')).map(async item=>({...item,wire:await read(item.name+'.json')})));
