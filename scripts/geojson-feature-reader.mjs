import { createReadStream } from 'node:fs'

const FEATURES_KEY = '"features"'

export async function* readGeoJsonFeatures(filePath) {
  let state = 'search'
  let searchWindow = ''
  let featureBuffer = ''
  let objectDepth = 0
  let insideString = false
  let escaped = false
  let foundArray = false
  let closedArray = false

  for await (const chunk of createReadStream(filePath, { encoding: 'utf8' })) {
    for (const character of chunk) {
      if (state === 'search') {
        searchWindow = (searchWindow + character).slice(-FEATURES_KEY.length)

        if (searchWindow === FEATURES_KEY) {
          state = 'colon'
        }

        continue
      }

      if (state === 'colon') {
        if (/\s/.test(character)) continue
        if (character !== ':') {
          throw new Error('A propriedade features do GeoJSON é inválida.')
        }
        state = 'array'
        continue
      }

      if (state === 'array') {
        if (/\s/.test(character)) continue
        if (character !== '[') {
          throw new Error('A propriedade features precisa ser um array.')
        }
        foundArray = true
        state = 'items'
        continue
      }

      if (state === 'items') {
        if (/\s/.test(character) || character === ',') continue

        if (character === ']') {
          closedArray = true
          return
        }

        if (character !== '{') {
          throw new Error('O array features contém um registro inválido.')
        }

        featureBuffer = character
        objectDepth = 1
        insideString = false
        escaped = false
        state = 'feature'
        continue
      }

      featureBuffer += character

      if (insideString) {
        if (escaped) {
          escaped = false
        } else if (character === '\\') {
          escaped = true
        } else if (character === '"') {
          insideString = false
        }
        continue
      }

      if (character === '"') {
        insideString = true
      } else if (character === '{') {
        objectDepth += 1
      } else if (character === '}') {
        objectDepth -= 1

        if (objectDepth === 0) {
          yield JSON.parse(featureBuffer)
          featureBuffer = ''
          state = 'items'
        }
      }
    }
  }

  if (!foundArray) {
    throw new Error('O arquivo não contém um array features.')
  }

  if (!closedArray || state === 'feature') {
    throw new Error('O GeoJSON terminou antes do fim do array features.')
  }
}
