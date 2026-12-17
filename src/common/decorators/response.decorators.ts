import { SetMetadata } from '@nestjs/common';

export const RESPONSE_MESSAGE_KEY = 'response_message';
export const SKIP_RESPONSE_WRAP_KEY = 'skip_response_wrap';

/** Sets the "message" in the success envelope: @ResponseMessage('Event created') */
export const ResponseMessage = (message: string) =>
  SetMetadata(RESPONSE_MESSAGE_KEY, message);

/** Opts a route out of the envelope (the Paystack webhook needs a plain reply). */
export const SkipResponseWrap = () => SetMetadata(SKIP_RESPONSE_WRAP_KEY, true);
