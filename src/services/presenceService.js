import {
  onDisconnect,
  onValue,
  push,
  ref,
  remove,
  serverTimestamp,
  set,
} from 'firebase/database'
import { realtimeDatabase } from './firebase.js'

export function startPresence(userId, onError) {
  const userPresenceRef = ref(realtimeDatabase, `presence/${userId}`)
  const connectionRef = push(userPresenceRef)
  const connectedRef = ref(realtimeDatabase, '.info/connected')
  let stopped = false
  let disconnectRegistered = false

  const unsubscribe = onValue(connectedRef, snapshot => {
    if (snapshot.val() !== true || stopped) return

    const disconnectOperation = onDisconnect(connectionRef)
    void disconnectOperation.remove()
      .then(async () => {
        disconnectRegistered = true
        if (stopped) {
          await disconnectOperation.cancel()
          return
        }
        await set(connectionRef, {
          online: true,
          lastChanged: serverTimestamp(),
        })
      })
      .catch(onError)
  }, onError)

  return () => {
    stopped = true
    unsubscribe()
    const cleanup = disconnectRegistered
      ? onDisconnect(connectionRef).cancel()
      : Promise.resolve()
    void cleanup
      .then(() => remove(connectionRef))
      .catch(onError)
  }
}

export function subscribeToPresence(onChange, onError) {
  return onValue(ref(realtimeDatabase, 'presence'), snapshot => {
    const users = {}
    snapshot.forEach(userSnapshot => {
      let online = false
      let lastChanged = 0
      userSnapshot.forEach(connectionSnapshot => {
        const connection = connectionSnapshot.val()
        if (connection?.online === true) online = true
        if (Number.isFinite(connection?.lastChanged)) {
          lastChanged = Math.max(lastChanged, connection.lastChanged)
        }
      })
      if (online) users[userSnapshot.key] = {online, lastChanged}
    })
    onChange(users)
  }, onError)
}
