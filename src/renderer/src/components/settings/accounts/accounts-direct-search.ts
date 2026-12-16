import { translateSearchKeyword } from '../search/settings-search-keywords'
import { directAgents } from '../../../../../shared/agent-accounts/direct-profiles'
import type { SettingsSearchEntry } from '../search/settings-search'
import { translate } from '@/i18n/i18n'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
export const getDirectSearchEntries = createLocalizedCatalog((): SettingsSearchEntry[] => [
  {
    targetSectionId: 'accounts-direct',
    title: translate('accounts.direct.title', 'Custom providers and models'),
    keywords: [
      translate('directManager.upstreams', 'Upstreams'),
      translate('directManager.localConfig', 'Local configuration'),
      ...translateSearchKeyword(
        'accounts.direct.keywords',
        'API provider model endpoint cc-switch auxiliary prompt polish commit title'
      ),
      ...Object.values(directAgents).map((agent) => agent.label)
    ]
  }
])
