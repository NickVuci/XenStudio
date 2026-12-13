// A document's rhythm is null or a validated reference collection of independent grids.
import {validateReferenceCollection,createReferenceCollection} from '../../packages/xen-rhythm/index.mjs';
export function validateDocumentRhythm(value){return value===null?null:validateReferenceCollection(value);}
export function asReferenceCollection(value){return value===null||value===undefined?createReferenceCollection([]):validateReferenceCollection(value);}
