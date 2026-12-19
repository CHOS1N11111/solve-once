import type { ModelUsage } from '../tools/model.ts'

// Only these locally generated diagnostics may cross the desk boundary.
const reasons = {
  timeout: 'The request timed out. Usage may still be recorded.',
  transport: 'Could not reach the provider. Check the connection and API base.',
  provider: 'The provider returned an error. Check the model and API settings.',
  invalid: 'The provider did not return a valid, complete text response.',
  limit: 'The output limit was reached. Check the budget for reasoning and visible text.',
  review: 'The draft requires specialist review.',
}

export class ModelRequestError extends Error {
  readonly usage?: ModelUsage

  constructor(reason: keyof typeof reasons, status?: number, usage?: ModelUsage) {
    const http = status && Number.isInteger(status) && status >= 300 && status < 600 ? ' HTTP ' + status + '.' : ''
    const detail = status === 401 || status === 403 ? 'Check the API key and model permissions.'
      : status === 429 ? 'Check provider limits and usage before trying again.' : reasons[reason]
    const cost = usage && Number.isSafeInteger(usage.totalTokens) && usage.totalTokens >= 0
      ? ' The provider reported ' + usage.totalTokens + ' tokens.' : ''
    super('The model request failed.' + http + ' ' + detail + cost)
    if (usage) this.usage = usage
  }
}
