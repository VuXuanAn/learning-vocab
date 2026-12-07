export type ImagePinTarget = { kind: 'note' | 'folder'; id: string }

export interface VocabularyImagePin {
  id: string
  x: number
  y: number
  target: ImagePinTarget
}

export interface VocabularyImage {
  id: string
  name: string
  image: Blob
  createdAt: number
  pins: VocabularyImagePin[]
}
