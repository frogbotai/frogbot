export type { VMErrorCode } from '../errors/catalog.js';
export {
  machineOf,
  requireCredentialPorts,
  requireEnforceable,
  specOf,
} from '../vm/machine.js';
export type { VMErrorCode } from '../errors/catalog.js';
<<<<<<< HEAD
export { requireCredentialPorts, requireEnforceable } from '../vm/machine.js';
=======
export { machineOf, requireEnforceable, specOf } from '../vm/machine.js';
>>>>>>> cfe94528d (feat(plugin-environments): add environments defined in config, with credentials looked up on every start)
export type {
  FrogBotVM,
  VM,
  VMAccess,
  VMAccessArgs,
  VMAdapter,
  VMBinding,
  VMCallArgs,
  VMCapabilities,
  VMCommand,
  VMContextRef,
  VMCredentialDeclaration,
  VMCredentials,
  VMDirEntry,
  VMDriver,
  VMExec,
  VMExecChunk,
  VMExecEvent,
  VMExecExit,
  VMExecRead,
  VMExecStartArgs,
  VMFiles,
  VMFileStat,
  VMFileType,
  VMHostMethods,
  VMHostRule,
  VMLabels,
  VMMachine,
  VMMachineSpec,
  VMNetwork,
  VMRef,
  VMSize,
  VMState,
  VMTargetArgs,
} from '../vm/types.js';
