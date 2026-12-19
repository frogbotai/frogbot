import { agencyTestConfig } from '../template-agency/agencyConfig.js';
import { launchTestKeys, launchTestServerURL } from './keys.js';

export default await agencyTestConfig({ keys: launchTestKeys, serverURL: launchTestServerURL });
