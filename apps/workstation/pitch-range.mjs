// Supported pitch range of the workstation, in cents above 1 Hz, from the audio engine's bounds.
import {hzToPitch} from '../../packages/xen-math/index.mjs';
import {MIN_FREQUENCY,MAX_FREQUENCY} from '../../packages/xen-audio/index.mjs';
export const MIN_PITCH=hzToPitch(MIN_FREQUENCY),MAX_PITCH=hzToPitch(MAX_FREQUENCY);
