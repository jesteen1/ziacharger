/**
 * gpstracker.js — browser GPS helper for the EV Charger Station app.
 *
 * The Geolocation API only works in the browser and always needs the user's
 * permission. This module checks the current permission state, asks the
 * browser for a fresh position and keeps watching the position while the
 * driver is moving.
 *
 * Types live in this file as JSDoc so TypeScript can type-check it directly
 * (no separate .d.ts needed).
 */

/**
 * @typedef {Object} GpsPosition
 * @property {number} lat
 * @property {number} lng
 * @property {number} accuracy
 * @property {number | null} heading
 * @property {number | null} speed
 * @property {number} timestamp
 */

/**
 * @typedef {"granted" | "prompt" | "denied" | "unsupported" | "unknown"} GpsPermissionState
 */

/**
 * @typedef {Object} GpsPositionOptions
 * @property {boolean} [enableHighAccuracy]
 * @property {number} [timeout]
 * @property {number} [maximumAge]
 */

/**
 * @typedef {Error & { code?: number }} GpsError
 */

/** How often an active watch re-checks the location permission (milliseconds). */
const PERMISSION_CHECK_INTERVAL_MS = 5000;

const PERMISSION_DISABLED_MESSAGE =
  "GPS permission was disabled. Allow location access in your browser settings to continue.";

/**
 * Active watches: watchId → stop function (clears the browser watch AND the
 * permission timer).
 * @type {Map<number, () => void>}
 */
const activeWatches = new Map();

/**
 * @param {string} message
 * @param {number} [code]
 * @returns {GpsError}
 */
function makeGpsError(message, code) {
  const error = /** @type {GpsError} */ (new Error(message));
  if (typeof code === "number") error.code = code;
  return error;
}

/**
 * Human-readable message for a GeolocationPositionError (or any error).
 * @param {unknown} error
 * @returns {string}
 */
export function describeGpsError(error) {
  if (error && typeof error === "object" && "code" in error && typeof error.code === "number") {
    switch (error.code) {
      case 1:
        return "Location permission denied. Allow location access in your browser settings to use live GPS.";
      case 2:
        return "Location unavailable. Check that device location services are switched on.";
      case 3:
        return "Location request timed out. Please try again.";
      default:
        return "Unable to read your location.";
    }
  }
  if (error instanceof Error && error.message) return error.message;
  return "Unable to read your location.";
}

/**
 * True when this browser exposes the Geolocation API.
 * @returns {boolean}
 */
export function isGeolocationSupported() {
  return (
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    "geolocation" in navigator
  );
}

/**
 * Current permission state for geolocation:
 * "granted" | "prompt" | "denied" | "unsupported" | "unknown"
 * (Safari and some browsers cannot query it and return "unknown".)
 * @returns {Promise<GpsPermissionState>}
 */
export async function getGpsPermissionState() {
  if (!isGeolocationSupported()) return "unsupported";
  try {
    if (navigator.permissions && typeof navigator.permissions.query === "function") {
      const result = await navigator.permissions.query({ name: "geolocation" });
      return result.state;
    }
  } catch {
    // Permissions API does not know "geolocation" in this browser.
  }
  return "unknown";
}

/**
 * @param {Position} position
 * @returns {GpsPosition}
 */
function toPosition(position) {
  return {
    lat: position.coords.latitude,
    lng: position.coords.longitude,
    accuracy: position.coords.accuracy ?? 0,
    heading: Number.isFinite(position.coords.heading) ? position.coords.heading : null,
    speed: Number.isFinite(position.coords.speed) ? position.coords.speed : null,
    timestamp: position.timestamp,
  };
}

/**
 * Ask the browser for one fresh GPS fix. Triggers the permission prompt on first use.
 * @param {GpsPositionOptions} [options]
 * @returns {Promise<GpsPosition>}
 */
export function getCurrentPosition(options = {}) {
  return new Promise((resolve, reject) => {
    if (!isGeolocationSupported()) {
      reject(makeGpsError("Geolocation is not supported by this browser."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve(toPosition(position)),
      (error) => reject(makeGpsError(describeGpsError(error), error.code)),
      {
        enableHighAccuracy: true,
        timeout: 20000,
        maximumAge: 0,
        ...options,
      }
    );
  });
}

/**
 * Start watching the driver's position.
 *
 * While the watch is active the permission is re-checked every 5 seconds.
 * If the user disables location permission (state becomes "denied"), the
 * browser watch and the timer are cleared automatically and onError receives
 * a "GPS permission was disabled…" error (code 1).
 *
 * Returns the watch id (pass it to clearWatch) or null when unsupported.
 * @param {(position: GpsPosition) => void} onUpdate
 * @param {(error: GpsError) => void} [onError]
 * @param {GpsPositionOptions} [options]
 * @returns {number | null}
 */
export function watchPosition(onUpdate, onError, options = {}) {
  if (!isGeolocationSupported()) {
    if (onError) onError(makeGpsError("Geolocation is not supported by this browser."));
    return null;
  }

  /** @type {number | null} */
  let watchId = null;
  /** @type {ReturnType<typeof setInterval> | null} */
  let permissionTimer = null;
  let stopped = false;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (permissionTimer !== null) {
      clearInterval(permissionTimer);
      permissionTimer = null;
    }
    if (watchId !== null) {
      navigator.geolocation.clearWatch(watchId);
      activeWatches.delete(watchId);
      watchId = null;
    }
  };

  /**
   * @param {string} message
   * @param {number} [code]
   */
  const fail = (message, code) => {
    stop();
    if (onError) onError(makeGpsError(message, code));
  };

  watchId = navigator.geolocation.watchPosition(
    (position) => {
      if (!stopped && onUpdate) onUpdate(toPosition(position));
    },
    (error) => {
      if (stopped) return;
      if (error && error.code === 1) {
        fail(PERMISSION_DISABLED_MESSAGE, 1);
      } else if (onError) {
        onError(makeGpsError(describeGpsError(error), error?.code));
      }
    },
    {
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 10000,
      ...options,
    }
  );

  activeWatches.set(watchId, stop);

  // Poll the permission state so a mid-watch revocation is detected even if
  // the browser does not deliver a geolocation error event.
  if (navigator.permissions && typeof navigator.permissions.query === "function") {
    let checking = false;
    permissionTimer = setInterval(async () => {
      if (stopped || checking) return;
      checking = true;
      try {
        const status = await navigator.permissions.query({ name: "geolocation" });
        if (!stopped && status.state === "denied") {
          fail(PERMISSION_DISABLED_MESSAGE, 1);
        }
      } catch {
        // Browser cannot answer the query for geolocation — keep watching.
      } finally {
        checking = false;
      }
    }, PERMISSION_CHECK_INTERVAL_MS);
  }

  return watchId;
}

/**
 * Stop a watch created by watchPosition(). Also clears its permission timer.
 * @param {number | null | undefined} watchId
 */
export function clearWatch(watchId) {
  if (watchId === null || watchId === undefined) return;
  const stop = activeWatches.get(watchId);
  if (stop) {
    stop();
    return;
  }
  if (isGeolocationSupported()) navigator.geolocation.clearWatch(watchId);
}

/**
 * Request permission + one position fix, then start watching.
 * Rejects with a readable error when permission is denied or GPS is off.
 * @param {(position: GpsPosition) => void} [onUpdate]
 * @param {(error: GpsError) => void} [onError]
 * @param {GpsPositionOptions} [options]
 * @returns {Promise<{ first: GpsPosition, watchId: number | null }>}
 */
export async function startGpsTracking(onUpdate, onError, options = {}) {
  if (!isGeolocationSupported()) {
    throw makeGpsError("Geolocation is not supported by this browser.");
  }
  const permission = await getGpsPermissionState();
  if (permission === "denied") {
    throw makeGpsError(
      "Location permission denied. Allow location access in your browser settings (site settings → Location) and try again.",
      1
    );
  }

  const first = await getCurrentPosition(options);
  if (onUpdate) onUpdate(first);

  const watchId = watchPosition(
    (position) => {
      if (onUpdate) onUpdate(position);
    },
    (error) => {
      if (onError) onError(error);
    },
    options
  );

  return { first, watchId };
}
