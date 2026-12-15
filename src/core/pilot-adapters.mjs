// Historical CORE-007D entry point retained for existing imports.
import {createAuthenticationAdapters} from './authentication-adapters.mjs';
export {createAuthenticationAdapters,stillToClip,verifyExport} from './authentication-adapters.mjs';
export function createPilotAdapters(options={}){return createAuthenticationAdapters({...options,scenarioId:'vid-auth-001'});}
