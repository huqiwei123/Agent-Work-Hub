import { shallowRef } from 'vue'
import type { Feature } from '../../packages/shared/featureModels'

// Host-supplied display names only. The host resolves credentials at dispatch.
export const modelLabels = shallowRef<Partial<Record<Feature, string>>>({})
