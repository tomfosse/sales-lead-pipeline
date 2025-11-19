export class NotFoundError extends Error {
  constructor(readonly resource: string) {
    super(`${resource} not found`);
  }
}

export class ConflictError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

export class UnauthorizedError extends Error {
  constructor() {
    super("A valid import token is required");
  }
}

export class AutomationUnavailableError extends Error {
  constructor(readonly webhook: string, cause?: unknown) {
    super(`n8n webhook "${webhook}" could not be reached`, { cause });
  }
}
