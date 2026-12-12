import { solve } from './engines/gss.mjs';
import { serve } from '../../../site/editor/worker-service.mjs';
serve(solve);
