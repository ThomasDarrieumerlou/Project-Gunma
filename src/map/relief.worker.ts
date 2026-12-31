import { drawRelief, type ReliefData } from './relief'

self.onmessage = async ({ data }: MessageEvent<ReliefData>) => {
  self.postMessage(await drawRelief(data).convertToBlob({ type: 'image/jpeg', quality: 0.92 }))
}
