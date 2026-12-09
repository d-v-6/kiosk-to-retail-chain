import type {GameState,Order} from './game-state'
// Order IDs are local to a location. Persisted delivery entries carry locationId
// and orderId in detail; consumers join both fields, never orderId alone.
export function orderReferenceKey(locationId:string,orderId:string):string {return JSON.stringify([locationId,orderId])}
export function findOrder(state:GameState,locationId:string,orderId:string):Order|undefined {return state.locations?.find(loc=>loc.id===locationId)?.orders.find(order=>order.id===orderId)}
