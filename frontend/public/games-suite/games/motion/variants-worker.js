import './engine.js';
import { boardSignature, generateVariant } from './variants.js';

let library;
let seen;

self.onmessage = ({ data }) => {
  if (data.library) {
    library = data.library;
    seen = new Set(Object.values(library).flatMap(entries =>
      entries.map(entry => boardSignature(entry.split(':')[1]))
    ));
  }
  for (const signature of data.dealt) seen.add(signature);
  const variant = generateVariant(self.Engine, library, data.tier, seen);
  seen.add(variant.signature);
  self.postMessage({ id: data.id, variant });
};
