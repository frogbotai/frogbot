import type {
  Document,
  JobsConfig as PayloadJobsConfig,
  JsonObject,
  Payload,
  PayloadRequest,
  TaskConfig as PayloadTaskConfig,
  TaskSlug,
  TypedJobs as PayloadTypedJobs,
  WorkflowConfig as PayloadWorkflowConfig,
  WorkflowHandler as PayloadWorkflowHandler,
} from 'payload';

import type { CollectionAccess } from '../collections/config/types.js';
import type { FrogBotTypes } from '../types/generated.js';
import type { PayloadCollectionConfig } from '../types/payload.js';
import type { FrogBotRequest } from '../types/request.js';
import type {
  Foreach,
  Parallel,
  RunInlineTaskFunction,
  WaitFor,
  WaitpointOptions,
} from './waitpoints/types.js';

/** The jobs collection in `jobsCollectionOverrides`. Its access functions get `FrogBotRequest`. */
export type JobsCollectionConfig = Omit<PayloadCollectionConfig, 'access'> & {
  access?: CollectionAccess;
};

type SwapRequest<A> = A extends unknown ? Omit<A, 'req'> & { req: FrogBotRequest } : never;

type RequestSwapped<F> = F extends (args: infer A) => infer R ? (args: SwapRequest<A>) => R : F;

type PayloadJobsAccess = NonNullable<PayloadJobsConfig['access']>;

type PayloadProcessingOrder = NonNullable<PayloadJobsConfig['processingOrder']>;

type PayloadSchedule = NonNullable<PayloadTaskConfig['schedule']>[number];

type PayloadScheduleHooks = NonNullable<PayloadSchedule['hooks']>;

type PayloadRetryConfig = Exclude<NonNullable<PayloadTaskConfig['retries']>, number>;

type PayloadBeforeSchedule = NonNullable<PayloadScheduleHooks['beforeSchedule']>;

type PayloadAfterSchedule = NonNullable<PayloadScheduleHooks['afterSchedule']>;

/** Decides whether a schedule queues a job. `defaultBeforeSchedule` is Payload's rule, which takes the same args. */
export type BeforeScheduleHook = (
  args: Omit<SwapRequest<Parameters<PayloadBeforeSchedule>[0]>, 'defaultBeforeSchedule'> & {
    defaultBeforeSchedule: BeforeScheduleHook;
  },
) => ReturnType<PayloadBeforeSchedule>;

type AfterScheduleArgs<A> = A extends unknown
  ? Omit<A, 'defaultAfterSchedule' | 'req'> & {
      defaultAfterSchedule: AfterScheduleHook;
      req: FrogBotRequest;
    }
  : never;

/** Runs after a schedule queued a job, failed or skipped. `status` narrows `error` and `job`. */
export type AfterScheduleHook = (
  args: AfterScheduleArgs<Parameters<PayloadAfterSchedule>[0]>,
) => ReturnType<PayloadAfterSchedule>;

/** A task's or workflow's schedule entry. Its hooks get `FrogBotRequest`. */
export type JobSchedule = Omit<PayloadSchedule, 'hooks'> & {
  hooks?: { afterSchedule?: AfterScheduleHook; beforeSchedule?: BeforeScheduleHook };
};

/** How a task or workflow retries. `shouldRestore` gets `FrogBotRequest`. */
export type JobRetries =
  | number
  | (Omit<PayloadRetryConfig, 'shouldRestore'> & {
      shouldRestore?: RequestSwapped<NonNullable<PayloadRetryConfig['shouldRestore']>>;
    });

export type JobsConfig = Omit<
  PayloadJobsConfig,
  'access' | 'jobsCollectionOverrides' | 'processingOrder' | 'tasks' | 'workflows'
> & {
  /** Who may cancel, queue and run jobs. Each function gets `FrogBotRequest`. */
  access?: { [K in keyof PayloadJobsAccess]?: RequestSwapped<PayloadJobsAccess[K]> };
  processingOrder?: RequestSwapped<PayloadProcessingOrder>;
  jobsCollectionOverrides?: (args: {
    defaultJobsCollection: JobsCollectionConfig;
  }) => JobsCollectionConfig;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Payload types its task list the same way
  tasks?: TaskConfig<any>[];
  waitpoints?: Partial<WaitpointOptions>;
  workflows?: WorkflowConfig<Document>[];
};

type WithoutExclusive<C> = C extends { key: unknown } ? Omit<C, 'exclusive'> : C;

export type TaskConfig<
  T extends keyof PayloadTypedJobs['tasks'] | { input: object; output: object } = TaskSlug,
> = Omit<
  PayloadTaskConfig<T>,
  'concurrency' | 'handler' | 'onFail' | 'onSuccess' | 'retries' | 'schedule'
> & {
  concurrency?: WithoutExclusive<PayloadTaskConfig<T>['concurrency']>;
  handler: string | TaskHandler<T>;
  onFail?: TaskCallback;
  onSuccess?: TaskCallback;
  retries?: JobRetries;
  schedule?: JobSchedule[];
};

type WithFrogBotRequest<A> = A extends { inlineTask: unknown; req: PayloadRequest }
  ? Omit<A, 'inlineTask' | 'req'> & { inlineTask: RunInlineTaskFunction; req: FrogBotRequest }
  : A extends { req: PayloadRequest }
    ? Omit<A, 'req'> & { req: FrogBotRequest }
    : A;

type PayloadTaskHandler<
  T extends keyof PayloadTypedJobs['tasks'] | { input: object; output: object },
> = Exclude<PayloadTaskConfig<T>['handler'], string>;

export type TaskHandler<
  T extends keyof PayloadTypedJobs['tasks'] | { input: object; output: object } = TaskSlug,
> = (
  args: WithFrogBotRequest<Parameters<PayloadTaskHandler<T>>[0]>,
) => ReturnType<PayloadTaskHandler<T>>;

export type TaskCallback = (
  args: WithFrogBotRequest<Parameters<NonNullable<PayloadTaskConfig['onSuccess']>>[0]>,
) => ReturnType<NonNullable<PayloadTaskConfig['onSuccess']>>;

export type UntypedJobs = {
  tasks: Record<string, { input?: JsonObject; output?: JsonObject }>;
  workflows: Record<string, { input: JsonObject }>;
};

type TypedJobs = FrogBotTypes['jobs'];

type JobTaskSlug = Extract<keyof TypedJobs['tasks'], string>;

type JobWorkflowSlug = Extract<keyof TypedJobs['workflows'], string>;

type WorkflowInput<T extends JobWorkflowSlug | object> = T extends JobWorkflowSlug
  ? TypedJobs['workflows'][T]['input']
  : T;

export type WorkflowHandler<T extends JobWorkflowSlug | object = object> = (
  args: WithFrogBotRequest<Parameters<PayloadWorkflowHandler<WorkflowInput<T>>>[0]> & {
    waitFor: WaitFor;
    foreach: Foreach;
    parallel: Parallel;
  },
) => ReturnType<PayloadWorkflowHandler<WorkflowInput<T>>>;

export type WorkflowConfig<T extends JobWorkflowSlug | object = object> = Omit<
  PayloadWorkflowConfig<WorkflowInput<T>>,
  'concurrency' | 'handler' | 'retries' | 'schedule' | 'slug'
> & {
  retries?: JobRetries;
  schedule?: JobSchedule[];
  concurrency?: WithoutExclusive<PayloadWorkflowConfig<WorkflowInput<T>>['concurrency']>;
  handler:
    | WorkflowHandler<T>
    | Exclude<PayloadWorkflowConfig<string>['handler'], PayloadWorkflowHandler<string>>;
  slug: T extends JobWorkflowSlug ? T : string;
};

type JobSlug = Extract<keyof (TypedJobs['tasks'] & TypedJobs['workflows']), string>;

type JobRequestArgs<T> = T extends { req?: PayloadRequest }
  ? Omit<T, 'req'> & { req?: FrogBotRequest | PayloadRequest }
  : T;

type JobRequestParameters<T extends unknown[]> = {
  [K in keyof T]: JobRequestArgs<T[K]>;
};

type JobQueueOptions = JobRequestArgs<
  Omit<Parameters<Payload['jobs']['queue']>[0], 'input' | 'task' | 'workflow'>
> & { jobId?: string };

type JobQueueInput =
  | {
      [T in JobTaskSlug]: {
        input: TypedJobs['tasks'][T]['input'];
        task: T;
        workflow?: never;
      };
    }[JobTaskSlug]
  | {
      [T in JobWorkflowSlug]: {
        input: TypedJobs['workflows'][T]['input'];
        task?: never;
        workflow: T;
      };
    }[JobWorkflowSlug];

export type JobQueueArgs<T extends JobSlug> = JobQueueOptions &
  JobQueueInput &
  ({ task: T } | { workflow: T });

type JobTaskStatus = {
  [T in JobTaskSlug]: Record<
    string,
    {
      complete: boolean;
      input: TypedJobs['tasks'][T]['input'];
      output: TypedJobs['tasks'][T]['output'];
      taskSlug: JobTaskSlug;
      totalTried: number;
    }
  >;
};

type JobQueueResult<T extends JobSlug> = Omit<
  Awaited<ReturnType<Payload['jobs']['queue']>>,
  'input' | 'taskStatus'
> & {
  input:
    | TypedJobs['tasks'][T & JobTaskSlug]['input']
    | TypedJobs['workflows'][T & JobWorkflowSlug]['input'];
  taskStatus: JobTaskStatus;
};

export type Jobs = {
  [K in Exclude<keyof Payload['jobs'], 'queue'>]: (
    ...args: JobRequestParameters<Parameters<Payload['jobs'][K]>>
  ) => ReturnType<Payload['jobs'][K]>;
} & {
  queue: <T extends JobSlug>(args: JobQueueArgs<T>) => Promise<JobQueueResult<T>>;
  resume: (args: {
    token: string;
    data: unknown;
    req?: FrogBotRequest | PayloadRequest;
  }) => Promise<{ jobId?: number | string }>;
};

declare const _nativeQueue: Payload['jobs']['queue'];

export type JobsRuntime = Omit<Payload['jobs'], 'queue'> & {
  resume: Jobs['resume'];
  queue: <T extends keyof (PayloadTypedJobs['tasks'] & PayloadTypedJobs['workflows'])>(
    args: Parameters<typeof _nativeQueue<T>>[0] & { jobId?: string },
  ) => ReturnType<typeof _nativeQueue<T>>;
};
