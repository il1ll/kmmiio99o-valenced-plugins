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

const RESEND_EVENTS = ['POST_CONNECTION_OPEN', 'CONNECTION_RESUMED']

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
	const allowed = () => !pluginState.pluginStopped && getSettings().enabled
	const resend = () => {
		if (allowed()) void applyActivity()
	}
	const restore = () => {
		if (allowed() && !isShowing()) void applyActivity()
	}
	for (const type of RESEND_EVENTS) {
		Dispatcher.subscribe(type, resend)
		cleanup(() => Dispatcher.unsubscribe(type, resend))
	}
	const subscription = AppState.addEventListener('change', state => {
		if (state === 'active') restore()
	})
	cleanup(() => subscription.remove())
	const store = (Stores as any).LocalActivityStore
	let showing = isShowing()
	const onChange = () => {
		const now = isShowing()
		const lost = showing && !now
		showing = now
		if (lost) restore()
	}
	store?.addChangeListener?.(onChange)
	cleanup(() => store?.removeChangeListener?.(onChange))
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
