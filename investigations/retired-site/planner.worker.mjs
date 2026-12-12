import { planShelves } from '../../planners/shelf.mjs';
self.onmessage = ({ data }) => self.postMessage(planShelves(data));
