// Vitest setup file
// Custom matchers can be added here
import { expect } from 'vitest';

expect.extend({
  toBeValidWeChatApiResponse(received) {
    const isValid = received && (typeof received.ret === 'number' || typeof received.errmsg === 'string');
    return {
      pass: isValid,
      message: () => `Expected ${JSON.stringify(received)} to be a valid WeChat API response`,
    };
  },
});
