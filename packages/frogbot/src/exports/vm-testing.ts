export type { FakeVMCommandResult, FakeVMHandler } from '../vm/fake/exec.js';
export type { FakeDisk } from '../vm/fake/files.js';
export {
  fakeVMAdapter,
  type FakeVMAdapterOptions,
  fakeVMPlaceholder,
  type FakeVMSimulate,
  type TestVMSimulate,
} from '../vm/fake/index.js';
export { testVMAdapter, type TestVMAdapterOptions } from '../vm/testing.js';
