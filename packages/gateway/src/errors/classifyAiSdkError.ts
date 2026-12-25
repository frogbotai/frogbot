import {
  EmptyResponseBodyError,
  Experimental_EvaluationUnsupportedQuestionTypeError,
  InvalidArgumentError,
  InvalidResponseDataError,
  NoContentGeneratedError,
  NoSuchProviderReferenceError,
  UnsupportedFunctionalityError,
} from '@ai-sdk/provider';
import {
  DownloadError,
  InvalidDataContentError,
  InvalidMessageRoleError,
  InvalidStreamPartError,
  InvalidToolApprovalError,
  InvalidToolInputError,
  MessageConversionError,
  MissingToolResultsError,
  NoImageGeneratedError,
  NoObjectGeneratedError,
  NoOutputGeneratedError,
  NoSpeechGeneratedError,
  NoSuchToolError,
  NoTranscriptGeneratedError,
  NoVideoGeneratedError,
  ToolCallNotFoundForApprovalError,
  ToolCallRepairError,
  ToolChoiceViolationError,
  UIMessageStreamError,
} from 'ai';

/**
 * Whose fault an AI SDK error is: the caller (422) or the provider (502). `undefined` means
 * neither, which answers 500.
 */
export function classifyAiSdkError(err: unknown): 'client' | 'upstream' | undefined {
  if (
    EmptyResponseBodyError.isInstance(err) ||
    InvalidResponseDataError.isInstance(err) ||
    NoContentGeneratedError.isInstance(err) ||
    NoImageGeneratedError.isInstance(err) ||
    NoObjectGeneratedError.isInstance(err) ||
    NoOutputGeneratedError.isInstance(err) ||
    NoSpeechGeneratedError.isInstance(err) ||
    NoTranscriptGeneratedError.isInstance(err) ||
    NoVideoGeneratedError.isInstance(err) ||
    InvalidStreamPartError.isInstance(err) ||
    UIMessageStreamError.isInstance(err) ||
    DownloadError.isInstance(err) ||
    ToolCallRepairError.isInstance(err) ||
    ToolChoiceViolationError.isInstance(err)
  ) {
    return 'upstream';
  }

  if (
    InvalidArgumentError.isInstance(err) ||
    Experimental_EvaluationUnsupportedQuestionTypeError.isInstance(err) ||
    InvalidDataContentError.isInstance(err) ||
    InvalidMessageRoleError.isInstance(err) ||
    MessageConversionError.isInstance(err) ||
    InvalidToolInputError.isInstance(err) ||
    InvalidToolApprovalError.isInstance(err) ||
    ToolCallNotFoundForApprovalError.isInstance(err) ||
    MissingToolResultsError.isInstance(err) ||
    NoSuchToolError.isInstance(err) ||
    NoSuchProviderReferenceError.isInstance(err) ||
    UnsupportedFunctionalityError.isInstance(err)
  ) {
    return 'client';
  }

  return undefined;
}
