// The error codes the backend validates with and the frontend translates: the keys of the English error messages.
import type en from '../../../frontend/src/i18n/messages/errors.en.json';

export type ErrorCode = keyof typeof en.messages;
