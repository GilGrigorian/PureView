import { registerBackground } from './background.ts';
import { inference } from './gecko-inference.ts';

registerBackground(inference, 8);
