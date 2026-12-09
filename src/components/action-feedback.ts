export interface ActionFeedback { message: string; type: 'success' | 'error'; invalid?: boolean }
export type FeedbackMap = Record<string, ActionFeedback | undefined>
