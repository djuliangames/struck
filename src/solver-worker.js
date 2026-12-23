import { solveDrum } from './solver.js';

const QUALITY = {
  quick: { nodes: 1200, count: 32 },
  full: { nodes: 6500, count: 96 },
};

onmessage = ({ data: { job, poly, quality } }) => {
  try {
    const skin = solveDrum(poly, QUALITY[quality]);
    postMessage({ job, skin }, [skin.index.buffer, skin.lambda.buffer, skin.shapes.buffer]);
  } catch (error) {
    postMessage({ job, error: String(error) });
  }
};
