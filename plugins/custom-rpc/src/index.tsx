import { Dispatcher } from '@valenced/discord/common/flux'
import { Stores } from '@valenced/discord/flux'
import { onSettingsModulesLoaded } from '@valenced/discord/modules/settings'
import { AppState } from 'react-native'
import { DEFAULT_NAME, DEFAULTS, SOCKET_ID } from './constants'
import { applyActivity, clearActivity } from './lib/activity'
import { getSettings, pluginState, setStorage } from './lib/state'
import { maybePromptActivityBlocked } from './ui/components/ActivityVisibilityNotice'
import { registerImagePages } from './ui/routes'
import Settings from './ui/Settings'
import type { CustomRpcStorage } from './types'

const RESEND_EVENTS = [
	'CONNECTION_OPEN',
	'POST_CONNECTION_OPEN',
	'CONNECTION_RESUMED',
]

const WATCH_MS = 30000

function isShowing() {
	const store = (Stores as any).LocalActivityStore
	const activities = store?.getActivities?.()
	if (!Array.isArray(activities)) return true
	const name = getSettings().applicationName.trim() || DEFAULT_NAME
	return activities.some(
		(activity: any) =>
			activity?.socketId === SOCKET_ID || activity?.name === name,
	)
}

function keepAlive(cleanup: (fn: () => unknown) => void) {
	let timer: ReturnType<typeof setTimeout> | undefined
	const resend = (delay: number) => {
		if (timer) clearTimeout(timer)
		timer = setTimeout(() => {
			timer = undefined
			if (!pluginState.pluginStopped && getSettings().enabled)
				void applyActivity()
		}, delay)
	}
	const onEvent = () => resend(1500)
	for (const type of RESEND_EVENTS) {
		Dispatcher.subscribe(type, onEvent)
		cleanup(() => Dispatcher.unsubscribe(type, onEvent))
	}
	const subscription = AppState.addEventListener('change', state => {
		if (state === 'active') resend(500)
	})
	const watch = setInterval(() => {
		if (pluginState.pluginStopped || !getSettings().enabled) return
		if (AppState.currentState === 'active' && !isShowing()) resend(0)
	}, WATCH_MS)
	cleanup(() => {
		subscription.remove()
		clearInterval(watch)
		if (timer) clearTimeout(timer)
	})
}

export default plugin<{ jsonStorage: CustomRpcStorage }>({
	jsonStorage: {
		load: true,
		default: DEFAULTS,
	},
	async start({ cleanup, jsonStorage }) {
		setStorage(jsonStorage)
		pluginState.pluginStopped = false
		if (!jsonStorage.loaded) await jsonStorage.get()
		if (pluginState.pluginStopped) return

		cleanup(onSettingsModulesLoaded(() => cleanup(registerImagePages())))

		// Stop showing a stale activity when the plugin is disabled.
		if (!getSettings().enabled) {
			clearActivity()
		} else {
			applyActivity()
		}

		keepAlive(cleanup)

		// Surface a filtered activity without requiring the settings page to be
		// opened, since Discord reports success either way.
		maybePromptActivityBlocked()

		cleanup(
			jsonStorage.subscribe(update => {
				if (!(update.enabled ?? getSettings().enabled)) {
					clearActivity()
				} else {
					applyActivity()
				}
			}),
		)
	},
	stop() {
		pluginState.pluginStopped = true
		clearActivity()
	},
	SettingsComponent: Settings,
})
