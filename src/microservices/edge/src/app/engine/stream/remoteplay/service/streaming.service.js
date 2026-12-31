import { gameKernel, readToken } from "../../../../libs/api.js";
import { kernelRequest, kernelTarget } from "../../../../libs/kernel-channel.js";
// LES APPELS DE LA PARTIE, CHEZ LE SERVEUR OÙ L'ON JOUE (`gameKernel`, libs/api.js — chantier 85) : la réponse du
// kernel, `{ok, status, data, errorMessage}`. Ils passaient par libs/api-client.js, un client de plus, retiré.

// WebRTC Offer request

// WebRTC Offer response

// WebRTC Answer request

// WebRTC ICE Candidate request

// Remote Play Session info

// Latency statistics

/**
 * Streaming service
 */
export const streamingService = {
	/**
	 * Create WebRTC Offer
	 */
	createOffer: async (payload) => {
		const hasPayload = payload && Object.keys(payload).length > 0;
		return gameKernel("/remoteplay/webrtc/offer", {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
			},
			body: hasPayload ? JSON.stringify(payload) : undefined,
		});
	},

	/**
	 * Send WebRTC Answer
	 */
	/**
	 * Create or retrieve a Remote Play Session from Host ID. username is
	 * optional (falls back to "anonymous" server-side) — sent so the Go
	 * backend can mirror this session into its cross-platform sessions
	 * registry with a real Initiator (see internal/sessions/pool.go).
	 */
	// LANCER UNE CONSOLE — la commande `launch` du centre de messages, comme
	// les deux autres plateformes. Le kernel lance, puis demande au runtime la
	// poignée de main Takion sur le port obtenu — les clés d'appairage de la
	// console ne traversent jamais le kernel (voir `launch_remoteplay.go`).
	//
	// La réponse garde l'enveloppe d'avant (`data.sessionId`), et un refus
	// LÈVE une erreur portant le message du kernel : Platforms.jsx y reconnaît le
	// temps de repos de la console (« init/ctrl rejected »).
	//
	// `settings` — le flux de la console dans ce navigateur (Platforms.jsx,
	// streamOf), son débit « Auto » déjà mesuré (withNetworkBitrate), dans le
	// vocabulaire et les champs du lancement d'un jeu (`launchSession`,
	// libs/play.js) : le kernel le revalide, puis le runtime le traduit
	// pour la console. Absent : le défaut de toutes les consoles, 720p à 60.
	//
	// `pin` — « Mon code PIN de fédération », chez `host` quand la connexion
	// l'exige (chantier 107, libs/federation-pin.js) : Remote Play compris.
	//
	// `askPasscode(refused)` — LE CODE DE CONNEXION D'UNE CONSOLE PROTÉGÉE
	// (`#1071`) : elle le demande PENDANT le lancement, qui attend la réponse
	// de la page (`launch.answer`), et le redemande tant qu'elle le refuse.
	// Sans code (l'écran abandonné, ou un appelant qui ne sait pas le
	// demander), une réponse vide rend la console tout de suite.
	startSession: async (hostId, username, host = null, settings = null, pin = null, { askPasscode } = {}) => {
		const target = kernelTarget(host, readToken());
		let settled = false;
		const onProgress = async (message, frame) => {
			if (message?.question !== "console.passcode") {
				return;
			}
			const passcode = await askPasscode?.(Boolean(message.refused));

			if (!settled) {
				kernelRequest(target, "launch.answer", { launchId: frame.launchId, answer: passcode || "" });
			}
		};
		const result = await kernelRequest(target, "launch", {
			platform: "remoteplay",
			hostId,
			...(username ? { username } : {}),
			...(pin ? { pin } : {}),
			...(settings?.resolution ? { resolution: settings.resolution } : {}),
			...(settings?.frameRate ? { fps: Number(settings.frameRate) } : {}),
			...(settings?.bitrate && settings.bitrate !== "auto"
				? { bitrate: Number(settings.bitrate) }
				: {}),
		}, { onProgress });
		settled = true;
		if (!result.ok) {
			// La réponse entière voyage avec l'erreur : un refus « une autre
			// partie est là » porte de quoi proposer un choix (LaunchConflict).
			throw Object.assign(new Error(result.errorMessage || `Request failed: ${result.status}`), { status: result.status, result });
		}

		return result;
	},

	/**
	 * Connect WebRTC Session to Remote Play Session
	 */
	connectToRemotePlaySession: async (webrtcSessionId, remotePlaySessionId) => {
		return gameKernel(
			`/remoteplay/webrtc/connect/${webrtcSessionId}/${remotePlaySessionId}`,
			{
				method: "POST",
			},
		);
	},

	/**
	 * Delete WebRTC Session
	 */
	deleteSession: async (sessionId) => {
		return gameKernel(`/remoteplay/webrtc/session/${sessionId}`, {
			method: "DELETE",
		});
	},

	/**
	 * Request a keyframe
	 */
	requestKeyframe: async (sessionId) => {
		return gameKernel(
			`/remoteplay/webrtc/session/${encodeURIComponent(sessionId)}/keyframe`,
			{
				method: "POST",
			},
		);
	},
};
