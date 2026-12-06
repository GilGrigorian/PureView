import { registerBackground } from './background.ts';
import { inference } from './chromium-inference.ts';

registerBackground(inference, 24);
