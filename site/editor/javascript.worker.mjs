import { solve } from './engines/javascript.mjs';
import { serve } from './worker-service.mjs';
serve(solve);
