"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import "leaflet/dist/leaflet.css";
import AuthNav from "@/app/components/AuthNav";
import ReportPopup, { type ReportPopupData } from "@/app/components/ReportPopup";
import {
  clearWatch,
  getCurrentPosition,
  getGpsPermissionState,
  isGeolocationSupported,
  startGpsTracking,
  type GpsPermissionState,
} from "@/app/api/gpstracker";
import type {
  Circle as LeafletCircle,
  LayerGroup,
  Map as LeafletMap,
  Marker as LeafletMarker,
} from "leaflet";
import {
  BROKEN_REPORT_THRESHOLD,
  REPORT_RADIUS_M,
  reportStation,
  ticketRaiserLabel,
  useEvStore,
  type Connector,
  type Station,
} from "@/app/api/evStore";
import { useAuth } from "@/app/api/authStore";
import { isInIndia } from "@/app/api/indiaGeo";

interface GeoStation extends Station {
  distanceKm: number;
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  recommendedStationId?: string;
}

type LeafletModule = typeof import("leaflet");

type ConnectorFilter = Connector | "All";

const CONNECTORS: Connector[] = ["CCS2", "Type 2", "CHAdeMO", "Tesla Supercharger"];
const CONNECTOR_FILTERS: ConnectorFilter[] = ["All", ...CONNECTORS];

// Default simulated position (New Delhi, India) used before the user allows GPS.
const DEFAULT_LAT = 28.6139;
const DEFAULT_LNG = 77.209;
const DEFAULT_ACCURACY_M = 80;

/** How many station cards are rendered at once (1526 stations total). */
const PAGE_SIZE = 24;

const STATUS_COLORS: Record<Station["status"], string> = {
  Available: "#10b981",
  Charging: "#06b6d4",
  Faulty: "#f43f5e",
  Offline: "#64748b",
};

const STATUS_BADGES: Record<Station["status"], { bg: string; color: string }> = {
  Available: { bg: "#d1fae5", color: "#047857" },
  Charging: { bg: "#cffafe", color: "#0e7490" },
  Faulty: { bg: "#ffe4e6", color: "#be123c" },
  Offline: { bg: "#e2e8f0", color: "#475569" },
};


// Haversine distance between two coordinates, in km.
function calculateDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(1));
}

function detectConnectorFromText(text: string): Connector | null {
  const t = text.toLowerCase();
  if (t.includes("tesla") || t.includes("supercharger")) return "Tesla Supercharger";
  if (t.includes("chademo")) return "CHAdeMO";
  if (t.includes("type 2") || t.includes("type2")) return "Type 2";
  if (t.includes("ccs")) return "CCS2";
  return null;
}

function detectDistrictFromText(text: string, names: string[]): string | null {
  const t = text.toLowerCase();
  let best: string | null = null;
  for (const name of names) {
    const lower = name.toLowerCase();
    if (lower.length >= 4 && t.includes(lower) && (!best || name.length > best.length)) {
      best = name;
    }
  }
  return best;
}

export default function EvChargingControlPage() {
  const { stations, tickets } = useEvStore();
  const { user, ready } = useAuth();
  const canUseApp = ready && user?.role === "user";
  const myTickets = user
    ? tickets.filter(
        (t) => t.raiserType === "customer" && t.raiserEmail === user.email.toLowerCase()
      )
    : [];

  // Unique districts present in the station dataset (station rows repeat each
  // district twice) — Set deduplicates `${state}::${district}` keys.
  const districtOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: Array<{ key: string; district: string; state: string }> = [];
    for (const station of stations) {
      const key = `${station.state}::${station.district}`;
      if (seen.has(key)) continue;
      seen.add(key);
      options.push({ key, district: station.district, state: station.state });
    }
    options.sort(
      (a, b) => a.state.localeCompare(b.state) || a.district.localeCompare(b.district)
    );
    return options;
  }, [stations]);

  const groupedDistricts = useMemo(() => {
    const groups = new Map<string, Array<{ key: string; district: string; state: string }>>();
    for (const option of districtOptions) {
      const list = groups.get(option.state) ?? [];
      list.push(option);
      groups.set(option.state, list);
    }
    return Array.from(groups.entries());
  }, [districtOptions]);

  const knownDistrictNames = useMemo(
    () => Array.from(new Set(districtOptions.map((o) => o.district))),
    [districtOptions]
  );
  const [selectedDistrict, setSelectedDistrict] = useState<string>("All Districts");
  const [listLimit, setListLimit] = useState<number>(PAGE_SIZE);
  const [outOfIndia, setOutOfIndia] = useState<boolean>(false);
  const [selectedConnector, setSelectedConnector] = useState<ConnectorFilter>("All");

  // GPS state — starts with a simulated position until the browser grants access.
  const [driverLat, setDriverLat] = useState<number>(DEFAULT_LAT);
  const [driverLng, setDriverLng] = useState<number>(DEFAULT_LNG);
  const [accuracy, setAccuracy] = useState<number>(DEFAULT_ACCURACY_M);
  const [gpsTracking, setGpsTracking] = useState<boolean>(false);
  const [gpsBusy, setGpsBusy] = useState<boolean>(false);
  const [usingRealGps, setUsingRealGps] = useState<boolean>(false);
  const nearbyDistrictOptions = useMemo(() => {
    if (!usingRealGps) return [] as Array<{
      key: string;
      district: string;
      state: string;
      distanceKm: number;
      isCurrent: boolean;
    }>;

    const coordsByDistrict = new Map<string, Array<{ lat: number; lng: number }>>();
    for (const station of stations) {
      const key = `${station.state}::${station.district}`;
      const list = coordsByDistrict.get(key) ?? [];
      list.push({ lat: station.lat, lng: station.lng });
      coordsByDistrict.set(key, list);
    }

    return districtOptions
      .map((option) => {
        const coords = coordsByDistrict.get(option.key) ?? [];
        const distanceKm = coords.length
          ? Math.min(
              ...coords.map((c) =>
                calculateDistanceKm(driverLat, driverLng, c.lat, c.lng)
              )
            )
          : Number.POSITIVE_INFINITY;
        return { ...option, distanceKm };
      })
      .filter((option) => Number.isFinite(option.distanceKm))
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, 5)
      .map((option, index) => ({ ...option, isCurrent: index === 0 }));
  }, [usingRealGps, districtOptions, stations, driverLat, driverLng]);

  const gpsCurrentDistrictKey = nearbyDistrictOptions[0]?.key ?? null;
  const lastGpsDistrictKeyRef = useRef<string | null>(null);

  // GPS only updates the district state when it enters a new district; the menu
  // stays editable, so a manual choice is kept while GPS stays in the same district.
  useEffect(() => {
    if (!gpsTracking || !usingRealGps) {
      lastGpsDistrictKeyRef.current = null;
      return;
    }
    if (!gpsCurrentDistrictKey) return;
    if (lastGpsDistrictKeyRef.current === gpsCurrentDistrictKey) return;
    lastGpsDistrictKeyRef.current = gpsCurrentDistrictKey;
    setSelectedDistrict(gpsCurrentDistrictKey);
  }, [gpsTracking, usingRealGps, gpsCurrentDistrictKey]);
  const [gpsPermission, setGpsPermission] = useState<GpsPermissionState>("unknown");
  const [gpsStatus, setGpsStatus] = useState<string>("GPS ready — click Enable Live GPS");

  const [chatInput, setChatInput] = useState("");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      content:
        "Hello! I'm your Zia EV Assistant. Enable live GPS (or use the simulated location), pick a connector, and I'll find the nearest working charger for you.",
    },
  ]);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [reportPopup, setReportPopup] = useState<ReportPopupData | null>(null);

  // Leaflet map instances
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const leafletRef = useRef<LeafletModule | null>(null);
  const stationLayerRef = useRef<LayerGroup | null>(null);
  const driverMarkerRef = useRef<LeafletMarker | null>(null);
  const accuracyCircleRef = useRef<LeafletCircle | null>(null);
  const gpsWatchRef = useRef<number | null>(null);
  const hasFittedRef = useRef<boolean>(false);
  const [mapReady, setMapReady] = useState<boolean>(false);

  // Check the browser's current location-permission state on mount.
  useEffect(() => {
    let active = true;

    async function checkPermission() {
      if (!isGeolocationSupported()) {
        if (active) {
          setGpsPermission("unsupported");
          setGpsStatus("Geolocation not supported — using simulated position");
        }
        return;
      }
      const permission = await getGpsPermissionState();
      if (!active) return;
      setGpsPermission(permission);
      if (permission === "denied") {
        setGpsStatus("Location permission blocked — using simulated position");
      } else if (permission === "granted") {
        setGpsStatus("Location permission granted — click Enable Live GPS");
        // Permission already granted: take one silent fix so users outside
        // India are told immediately that the service is unavailable there.
        try {
          const pos = await getCurrentPosition({
            enableHighAccuracy: false,
            timeout: 8000,
            maximumAge: 60000,
          });
          if (!active) return;
          setDriverLat(pos.lat);
          setDriverLng(pos.lng);
          setAccuracy(pos.accuracy || 0);
          setUsingRealGps(true);
          setOutOfIndia(!isInIndia(pos.lat, pos.lng));
        } catch {
          // Keep the simulated India position when no fix is available.
        }
      } else {
        setGpsStatus("GPS ready — click Enable Live GPS to allow location access");
      }
    }

    void checkPermission();
    return () => {
      active = false;
    };
  }, []);

  // Stop watching GPS when leaving the page.
  useEffect(() => {
    return () => {
      clearWatch(gpsWatchRef.current);
      gpsWatchRef.current = null;
    };
  }, []);

  // Initialise the Leaflet map (Google-style Voyager tiles, no API key needed).
  useEffect(() => {
    let cancelled = false;

    async function initMap() {
      const container = mapContainerRef.current;
      if (!container || mapRef.current) return;

      const L = (await import("leaflet")).default;
      if (cancelled || !mapContainerRef.current) return;

      const map = L.map(container, {
        center: [DEFAULT_LAT, DEFAULT_LNG],
        zoom: 5,
        zoomControl: false,
        attributionControl: true,
      });

      L.control.zoom({ position: "bottomright" }).addTo(map);
      L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}",
        {
          maxZoom: 19,
          attribution:
            "Tiles &copy; Esri &mdash; Source: Esri, DeLorme, NAVTEQ, TomTom",
        }
      ).addTo(map);

      leafletRef.current = L;
      mapRef.current = map;
      stationLayerRef.current = L.layerGroup().addTo(map);
      setMapReady(true);
    }

    initMap().catch((err: unknown) => {
      console.error("Map failed to initialise:", err);
      setBannerMessage("Map tiles could not load — check your internet connection.");
    });

    return () => {
      cancelled = true;
      if (mapRef.current) mapRef.current.remove();
      mapRef.current = null;
      leafletRef.current = null;
      stationLayerRef.current = null;
      driverMarkerRef.current = null;
      accuracyCircleRef.current = null;
      setMapReady(false);
    };
  }, [canUseApp]);

  // Driver position marker + accuracy circle on the map.
  useEffect(() => {
    if (!mapReady || !leafletRef.current || !mapRef.current) return;
    const L = leafletRef.current;
    const map = mapRef.current;

    if (!driverMarkerRef.current) {
      const icon = L.divIcon({
        className: "ev-gps-icon",
        html: '<div class="ev-gps-dot"><span></span></div>',
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });
      driverMarkerRef.current = L.marker([driverLat, driverLng], {
        icon,
        interactive: false,
        zIndexOffset: 1000,
      }).addTo(map);
      accuracyCircleRef.current = L.circle([driverLat, driverLng], {
        radius: Math.max(accuracy, 60),
        color: "#6366f1",
        weight: 1.5,
        fillColor: "#6366f1",
        fillOpacity: 0.12,
      }).addTo(map);
    } else {
      driverMarkerRef.current.setLatLng([driverLat, driverLng]);
      accuracyCircleRef.current?.setLatLng([driverLat, driverLng]).setRadius(Math.max(accuracy, 60));
    }
  }, [mapReady, driverLat, driverLng, accuracy]);

  // Stations with distance calculated from the driver's position.
  const stationsWithDistance: GeoStation[] = stations
    .map((s) => ({
      ...s,
      distanceKm: calculateDistanceKm(driverLat, driverLng, s.lat, s.lng),
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm);

  const filteredStations = stationsWithDistance.filter((s) => {
    const districtMatch =
      selectedDistrict === "All Districts" ||
      `${s.state}::${s.district}` === selectedDistrict;
    const connectorMatch =
      selectedConnector === "All" || s.connector === selectedConnector;
    return districtMatch && connectorMatch;
  });

  // Map pins always show every station; list/dashboard uses filteredStations.
  const stationSignature = stationsWithDistance
    .map((s) => `${s.id}:${s.status}:${s.distanceKm}`)
    .join("|");

  useEffect(() => {
    if (!mapReady || !leafletRef.current || !stationLayerRef.current) return;
    const L = leafletRef.current;
    const layer = stationLayerRef.current;
    layer.clearLayers();

    stationsWithDistance.forEach((st) => {
      const color = STATUS_COLORS[st.status];
      const badge = STATUS_BADGES[st.status];
      const icon = L.divIcon({
        className: "",
        html: `<div class="ev-pin" style="--pin:${color}">⚡</div>`,
        iconSize: [30, 38],
        iconAnchor: [15, 36],
        popupAnchor: [0, -34],
      });

      L.marker([st.lat, st.lng], { icon, title: st.name, alt: st.name })
        .bindPopup(
          `<div class="ev-popup">
            <span class="ev-popup-badge" style="background:${badge.bg};color:${badge.color}">${st.status}</span>
            <h4>${st.name}</h4>
            <div class="ev-popup-meta">
              📍 ${st.address}, ${st.district}<br/>
              🔌 ${st.connector} · ${st.powerKw} kW<br/>
              💰 ₹${st.pricePerKwh}/kWh · 📏 ${st.distanceKm} km away
            </div>
          </div>`
        )
        .addTo(layer);
    });

    if (!hasFittedRef.current && stationsWithDistance.length > 0 && mapRef.current) {
      hasFittedRef.current = true;
      mapRef.current.fitBounds(
        stationsWithDistance.map((s) => [s.lat, s.lng] as [number, number]),
        { padding: [56, 56] }
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, stationSignature]);

  function recenterMap() {
    mapRef.current?.flyTo([driverLat, driverLng], 12, { duration: 0.8 });
  }

  async function handleGpsToggle() {
    if (gpsTracking) {
      clearWatch(gpsWatchRef.current);
      gpsWatchRef.current = null;
      setGpsTracking(false);
      setGpsStatus("GPS paused — using last known coordinates");
      return;
    }

    setGpsBusy(true);
    setGpsStatus("Requesting location permission…");

    try {
      const first: { value: [number, number] | null } = { value: null };

      const { watchId } = await startGpsTracking(
        (pos) => {
          first.value = [pos.lat, pos.lng];
          setDriverLat(pos.lat);
          setDriverLng(pos.lng);
          setAccuracy(pos.accuracy || 0);
          setUsingRealGps(true);
          setOutOfIndia(!isInIndia(pos.lat, pos.lng));
          setGpsStatus(`GPS active · ±${Math.round(pos.accuracy || 0)} m accuracy`);
        },
        (err) => {
          if (err.code === 1) {
            gpsWatchRef.current = null;
            setGpsTracking(false);
            setGpsPermission("denied");
            setGpsStatus(err.message);
            setBannerMessage(err.message);
          } else {
            setGpsStatus(`GPS error: ${err.message}`);
          }
        }
      );

      gpsWatchRef.current = watchId;
      setGpsTracking(true);
      setGpsPermission("granted");
      setBannerMessage("Live GPS connected — stations are sorted by your real distance.");
      if (first.value) {
        const points: [number, number][] = stations.map((s) => [s.lat, s.lng]);
        points.push(first.value);
        mapRef.current?.flyToBounds(points, { padding: [56, 56], maxZoom: 13 });
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Unable to read your location.";
      setGpsStatus(message);
      setGpsPermission(await getGpsPermissionState());
      setBannerMessage(`GPS: ${message}`);
    } finally {
      setGpsBusy(false);
    }
  }

  // Driver feedback — logged-in users only. Broken reports need a live GPS fix
  // within REPORT_RADIUS_M (50 m) of the charger to count toward the ticket threshold.
  async function handleDriverReport(stationId: string, worked: boolean) {
    const before = stations.find((s) => s.id === stationId);
    if (!before) return;
    if (!user) {
      setReportPopup({
        kind: "error",
        title: "Login required",
        message: "Please log in to report a charger.",
      });
      return;
    }

    let position: { lat: number; lng: number; accuracy: number } | null = null;
    if (!worked) {
      try {
        if (!isGeolocationSupported()) {
          throw new Error("Geolocation is not supported by this browser.");
        }
        const pos = await getCurrentPosition({
          enableHighAccuracy: true,
          timeout: 15000,
          maximumAge: 0,
        });
        position = { lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy };
      } catch (err) {
        setReportPopup({
          kind: "warning",
          title: "Location needed",
          message: `Location is needed to report a broken charger. Allow location access and try again.${
            err instanceof Error ? ` (${err.message})` : ""
          }`,
        });
        return;
      }
    }

    const result = reportStation(
      stationId,
      worked,
      { name: user.name, email: user.email },
      position
    );

    if (!result.recorded) {
      switch (result.reason) {
        case "not_near":
          setReportPopup({
            kind: "warning",
            title: "Too far from the charger",
            message: `Please raise the ticket near the charging station — you're about ${Math.round(
              result.distanceMeters ?? 0
            )} m away from '${before.name}'. Reports count only within ${REPORT_RADIUS_M} m of the charger.`,
          });
          break;
        case "daily_limit":
          setReportPopup({
            kind: "warning",
            title: "Already reported today",
            message: `You already reported '${before.name}' today. You can report this station again tomorrow.`,
          });
          break;
        case "location_required":
          setReportPopup({
            kind: "warning",
            title: "Location needed",
            message:
              "Location is needed to report a broken charger. Allow location access and try again.",
          });
          break;
        case "login_required":
          setReportPopup({
            kind: "error",
            title: "Login required",
            message: "Please log in to report a charger.",
          });
          break;
        default:
          setReportPopup({
            kind: "error",
            title: "Report failed",
            message: "The report could not be recorded. Please try again.",
          });
      }
      return;
    }

    const nextFaulty = before.reportsCount.faulty + (worked ? 0 : 1);
    if (result.ticketCreated) {
      setReportPopup({
        kind: "success",
        title: "Ticket raised",
        message: `Ticket raised for '${before.name}' — thank you for reporting it! You can find another working charger nearby, or we will fix this one within 3 hours.`,
      });
    } else if (!worked) {
      setReportPopup({
        kind: "success",
        title: "Report saved",
        message: `Driver report recorded for '${before.name}' (${before.district}): Not Working 🔴 — ${Math.min(
          nextFaulty,
          BROKEN_REPORT_THRESHOLD
        )}/${BROKEN_REPORT_THRESHOLD} broken reports (within ${REPORT_RADIUS_M} m of the charger).`,
      });
    } else {
      setReportPopup({
        kind: "success",
        title: "Report saved",
        message: `Driver report recorded for '${before.name}' (${before.district}): Worked 🟢`,
      });
    }
  }

  // Zia Agent chat logic.
  function sendAgentMessage(rawText: string) {
    const userText = rawText.trim();
    if (!userText) return;

    setChatInput("");
    setChatMessages((prev) => [...prev, { role: "user", content: userText }]);

    const connector = detectConnectorFromText(userText) ?? selectedConnector;
    const connectorLabel = connector === "All" ? "any connector" : connector;
    const connectorStationsLabel =
      connector === "All" ? "stations of any connector type" : `${connector} stations`;
    const connectorMatches = (s: GeoStation) =>
      connector === "All" || s.connector === connector;
    const selectedOption = districtOptions.find((o) => o.key === selectedDistrict);
    const district =
      detectDistrictFromText(userText, knownDistrictNames) ??
      selectedOption?.district ??
      "All Districts";
    const inDistrict = (s: GeoStation) =>
      district === "All Districts" || s.district === district;

    const availableWorking = stationsWithDistance.filter(
      (s) => inDistrict(s) && connectorMatches(s) && s.status === "Available"
    );
    const anyWorking = stationsWithDistance.filter(
      (s) =>
        inDistrict(s) &&
        connectorMatches(s) &&
        (s.status === "Available" || s.status === "Charging")
    );
    const faultyStations = stationsWithDistance.filter(
      (s) =>
        inDistrict(s) &&
        connectorMatches(s) &&
        (s.status === "Faulty" || s.status === "Offline")
    );

    setTimeout(() => {
      const lower = userText.toLowerCase();
      const askingAboutFaults = /(faulty|broken|offline|down|ticket)/.test(lower);

      if (askingAboutFaults && faultyStations.length > 0) {
        const lines = faultyStations
          .slice(0, 3)
          .map((s) => `🔴 ${s.name} (${s.district}) — ${s.status}`)
          .join("\n");
        setChatMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content: `Operator alerts for ${connectorLabel} in ${district}:\n\n${lines}\n\nRepair tickets are already created in Zoho Desk / Cliq.`,
          },
        ]);
        return;
      }

      if (availableWorking.length > 0) {
        const best = availableWorking[0];
        setChatMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content: `🚗 [${usingRealGps ? "GPS Tracked" : "Position Approx."}] Nearest working & available station in ${best.district} matching ${connectorLabel}:\n\n📍 ${best.name} (${best.address})\n📏 Distance: ${best.distanceKm} km from your location\n⚡ Power: ${best.powerKw} kW | 💰 Price: ₹${best.pricePerKwh}/kWh\n🟢 Status: Verified Working & Free\n\nNavigation route dispatched! Drive safely.`,
            recommendedStationId: best.id,
          },
        ]);
      } else if (anyWorking.length > 0) {
        const best = anyWorking[0];
        setChatMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content: `⚠️ No fully free chargers for ${connectorLabel} right now, but here is the closest active station (${best.distanceKm} km away):\n\n📍 ${best.name} (${best.district}) — ${best.status}`,
            recommendedStationId: best.id,
          },
        ]);
      } else {
        setChatMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content: `❌ Warning: All ${connectorStationsLabel} in ${district} are currently Faulty or Offline! Operator tickets have been raised automatically.`,
          },
        ]);
      }
    }, 400);
  }

  function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    sendAgentMessage(chatInput);
  }

  const permissionLabel =
    gpsPermission === "granted"
      ? "Location allowed"
      : gpsPermission === "denied"
      ? "Location blocked"
      : gpsPermission === "unsupported"
      ? "GPS unsupported"
      : "Location not enabled";

  const permissionClass =
    gpsPermission === "granted"
      ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
      : gpsPermission === "denied"
      ? "bg-rose-500/10 border-rose-500/30 text-rose-300"
      : "bg-amber-500/10 border-amber-500/30 text-amber-300";

  if (!ready) {
    return (
      <div
        className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center text-xs text-slate-400"
        aria-busy="true"
      >
        Loading ziacharger…
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
        <header className="border-b border-slate-800 bg-slate-950/95 sticky top-0 z-30">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2">
            <Link href="/" className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-lg bg-emerald-600 flex items-center justify-center font-bold text-white shadow-lg shadow-emerald-600/30">
                ⚡
              </div>
              <span className="font-semibold text-white tracking-tight">
                EV Station Map &amp; GPS Tracker
              </span>
            </Link>
            <AuthNav />
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center px-4 py-16">
          <div className="w-full max-w-md rounded-3xl bg-slate-900 border border-slate-800 p-7 text-center space-y-4 shadow-2xl">
            <div className="mx-auto h-12 w-12 rounded-2xl bg-emerald-600 flex items-center justify-center text-xl shadow-lg shadow-emerald-600/30">
              🔒
            </div>
            <h1 className="text-xl font-bold text-white">Log in to use the charger map</h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              Login is required for the live map, charger reports and your repair ticket
              updates. Create an account in a few seconds.
            </p>
            <div className="flex flex-col gap-2">
              <Link
                href="/login"
                className="py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm"
              >
                Log in
              </Link>
              <Link
                href="/signup"
                className="py-2.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-emerald-500/50 text-slate-200 font-medium text-sm"
              >
                Create account
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (user.role === "maintenance") {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
        <header className="border-b border-slate-800 bg-slate-950/95 sticky top-0 z-30">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2">
            <Link href="/" className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-lg bg-emerald-600 flex items-center justify-center font-bold text-white shadow-lg shadow-emerald-600/30">
                ⚡
              </div>
              <span className="font-semibold text-white tracking-tight">
                EV Station Map &amp; GPS Tracker
              </span>
            </Link>
            <AuthNav />
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center px-4 py-16">
          <div className="w-full max-w-md rounded-3xl bg-slate-900 border border-rose-500/30 p-7 text-center space-y-4 shadow-2xl">
            <div className="mx-auto h-12 w-12 rounded-2xl bg-rose-600/90 flex items-center justify-center text-xl">
              ⛔
            </div>
            <h1 className="text-xl font-bold text-white">Wrong role — maintenance account</h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              This is the customer portal. Maintenance accounts cannot view the charger map,
              station data or customer tickets here. Please use the Maintenance Console.
            </p>
            <div className="flex flex-col gap-2">
              <Link
                href="/maintenance"
                className="py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-semibold text-sm"
              >
                Open Maintenance Console →
              </Link>
              <Link
                href="/"
                className="py-2.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-slate-600 text-slate-200 font-medium text-sm"
              >
                Back to home
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (outOfIndia) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
        <header className="border-b border-slate-800 bg-slate-950/95 sticky top-0 z-30">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2">
            <Link href="/" className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-lg bg-emerald-600 flex items-center justify-center font-bold text-white shadow-lg shadow-emerald-600/30">
                ⚡
              </div>
              <span className="font-semibold text-white tracking-tight">
                EV Station Map &amp; GPS Tracker
              </span>
            </Link>
            <AuthNav />
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center px-4 py-16">
          <div className="w-full max-w-md rounded-3xl bg-slate-900 border border-rose-500/30 p-7 text-center space-y-4 shadow-2xl">
            <div className="mx-auto h-12 w-12 rounded-2xl bg-rose-600/90 flex items-center justify-center text-xl">
              📍
            </div>
            <h1 className="text-xl font-bold text-white">
              Sorry, our service is not available outside India.
            </h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              ziacharger currently lists EV chargers in India only. Your GPS location appears
              to be outside India, so station data is hidden.
            </p>
            <Link
              href="/"
              className="block py-2.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-slate-600 text-slate-200 font-medium text-sm"
            >
              Back to home
            </Link>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-950/95 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/" className="flex items-center gap-2" title="Back to home">
              <div className="h-8 w-8 rounded-lg bg-emerald-600 flex items-center justify-center font-bold text-white shadow-lg shadow-emerald-600/30">
                ⚡
              </div>
              <span className="font-semibold text-white tracking-tight">
                EV Station Map &amp; GPS Tracker
              </span>
            </Link>
            <span className="hidden lg:inline-block text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 font-mono text-emerald-300">
              Live Map &amp; GPS
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 text-xs">
            <AuthNav />
            <span
              className={`hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono ${permissionClass}`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  gpsPermission === "granted"
                    ? "bg-emerald-400"
                    : gpsPermission === "denied"
                    ? "bg-rose-400"
                    : "bg-amber-400"
                }`}
              />
              {permissionLabel}
            </span>
            <button
              type="button"
              onClick={() => {
                void handleGpsToggle();
              }}
              disabled={gpsBusy}
              aria-label={gpsTracking ? "Stop live GPS tracking" : "Enable live GPS tracking"}
              className={`px-3 py-1.5 rounded-lg border font-medium flex items-center gap-1.5 transition-colors disabled:opacity-60 ${
                gpsTracking
                  ? "bg-emerald-600/20 border-emerald-500/40 text-emerald-300"
                  : "bg-slate-900 border-slate-800 text-slate-300 hover:border-indigo-500/50"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  gpsTracking ? "bg-emerald-400 animate-pulse" : "bg-slate-500"
                }`}
              />
              <span className="sm:hidden">
                {gpsBusy ? "Locating…" : gpsTracking ? "GPS On" : "Enable GPS"}
              </span>
              <span className="hidden sm:inline">
                {gpsBusy ? "Locating…" : gpsTracking ? "GPS Tracking Active" : "Enable Live GPS"}
              </span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 space-y-8 flex-1">
        {bannerMessage && (
          <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-center justify-between">
            <span>⚡ {bannerMessage}</span>
            <button
              type="button"
              onClick={() => setBannerMessage(null)}
              className="text-slate-400 hover:text-white font-bold ml-4"
            >
              ✕
            </button>
          </div>
        )}

        {/* Live Map & GPS section */}
        <section className="rounded-2xl bg-slate-900 border border-slate-800 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-xs font-mono uppercase text-indigo-400">
                Live Map · Google-style view
              </span>
              <h2 className="text-lg font-semibold text-white mt-0.5">
                Charging Station Network Map
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {usingRealGps ? "Live device GPS" : "Simulated position"} · {gpsStatus} · Your
                coordinates: ({driverLat.toFixed(5)}, {driverLng.toFixed(5)}) · ±
                {Math.round(accuracy)} m
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs font-mono">
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Available
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-cyan-400" /> Charging
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-400" /> Faulty
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-500" /> Offline
              </span>
            </div>
          </div>

          {/* Interactive Leaflet map */}
          <div className="relative w-full h-[360px] sm:h-[430px] rounded-xl overflow-hidden border border-slate-800 bg-slate-200">
            <div ref={mapContainerRef} className="absolute inset-0 z-0" />

            <div className="absolute top-3 left-3 z-[1000] flex flex-col items-start gap-2 pointer-events-none">
              <div className="px-3 py-1.5 rounded-full bg-white/95 text-slate-800 text-[11px] font-semibold shadow-md">
                <span className="sm:hidden">📍 {stationsWithDistance.length} stations</span>
                <span className="hidden sm:inline">
                  📍 {stationsWithDistance.length} stations ·{" "}
                  {usingRealGps ? "Live GPS position" : "Simulated position"}
                </span>
              </div>
              {gpsTracking && (
                <div className="px-3 py-1 rounded-full bg-emerald-600 text-white text-[10px] font-mono shadow-md flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" /> GPS tracking
                  active
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={recenterMap}
              className="absolute top-3 right-3 z-[1000] px-3 py-1.5 rounded-lg bg-white/95 hover:bg-white text-slate-800 text-xs font-semibold shadow-md border border-slate-200"
            >
              ◎ My location
            </button>
          </div>

          {!usingRealGps && (
            <div
              className={`p-3 rounded-xl border text-xs ${
                gpsPermission === "denied"
                  ? "bg-rose-500/10 border-rose-500/30 text-rose-300"
                  : "bg-amber-500/10 border-amber-500/30 text-amber-200"
              }`}
            >
              {gpsPermission === "denied"
                ? "Location access is blocked by your browser. Click the lock/site-settings icon in the address bar → Location → Allow, then press Enable Live GPS."
                : gpsPermission === "unsupported"
                ? "This browser does not support geolocation, so the map is showing a simulated position."
                : "The map is using a simulated position. Press Enable Live GPS — your browser will ask for permission, then the map will centre on your real location."}
            </div>
          )}
        </section>

        {/* Stations & Agent Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left Column: Stations Control */}
          <div className="lg:col-span-7 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-xl font-bold text-white">
                  Stations List ({filteredStations.length})
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Sorted by distance from your GPS position. Report a charger as worked or broken —{" "}
                  {BROKEN_REPORT_THRESHOLD} broken reports flag it as Faulty. Station states are
                  managed by the maintenance team.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedDistrict}
                  title="Filter stations by district"
                  onChange={(e) => {
                    setSelectedDistrict(e.target.value);
                    setListLimit(PAGE_SIZE);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white focus:outline-none"
                >
                  <option value="All Districts">All Districts</option>
                  {nearbyDistrictOptions.length > 0 && (
                    <optgroup label="Nearby districts (GPS)">
                      {nearbyDistrictOptions.map((o) => (
                        <option key={`nearby-${o.key}`} value={o.key}>
                          {o.district} · {o.distanceKm.toFixed(1)} km
                          {o.isCurrent ? " · current" : ""}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {groupedDistricts.map(([state, list]) => {
                    const remaining = list.filter(
                      (o) => !nearbyDistrictOptions.some((n) => n.key === o.key)
                    );
                    if (remaining.length === 0) return null;
                    return (
                      <optgroup key={state} label={state}>
                        {remaining.map((o) => (
                          <option key={o.key} value={o.key}>
                            {o.district}
                          </option>
                        ))}
                      </optgroup>
                    );
                  })}
                </select>

                <select
                  value={selectedConnector}
                  onChange={(e) => {
                    setSelectedConnector(e.target.value as ConnectorFilter);
                    setListLimit(PAGE_SIZE);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white focus:outline-none"
                >
                  {CONNECTOR_FILTERS.map((c) => (
                    <option key={c} value={c}>
                      {c === "All" ? "All" : c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-4">
              {filteredStations.slice(0, listLimit).map((st) => {
                const isMatchingConnector =
                  selectedConnector !== "All" && st.connector === selectedConnector;
                return (
                  <div
                    key={st.id}
                    className={`p-5 rounded-2xl bg-slate-900 border transition-all ${
                      st.status === "Available"
                        ? "border-emerald-500/40 shadow-lg shadow-emerald-500/5"
                        : st.status === "Charging"
                        ? "border-cyan-500/40"
                        : st.status === "Faulty"
                        ? "border-rose-500/50 bg-rose-950/10"
                        : "border-slate-800 opacity-75"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-white text-base">{st.name}</span>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                            {st.id}
                          </span>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                            📍 {st.distanceKm} km away
                          </span>
                          {isMatchingConnector && (
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                              ✓ matches {selectedConnector}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400 mt-1">
                          {st.address} •{" "}
                          <strong className="text-indigo-300">{st.district}</strong>
                        </div>
                      </div>

                      <span
                        className={`text-xs px-3 py-1 rounded-full font-semibold border flex items-center gap-1.5 ${
                          st.status === "Available"
                            ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                            : st.status === "Charging"
                            ? "bg-cyan-500/10 border-cyan-500/30 text-cyan-300"
                            : st.status === "Faulty"
                            ? "bg-rose-500/10 border-rose-500/30 text-rose-300 animate-pulse"
                            : "bg-slate-800 border-slate-700 text-slate-400"
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${
                            st.status === "Available"
                              ? "bg-emerald-400"
                              : st.status === "Charging"
                              ? "bg-cyan-400"
                              : st.status === "Faulty"
                              ? "bg-rose-400"
                              : "bg-slate-400"
                          }`}
                        />
                        {st.status}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-4 border-t border-slate-800/80 text-xs font-mono">
                      <div>
                        <span className="text-slate-500 block text-[10px]">CONNECTOR</span>
                        <span className="text-slate-200 font-semibold">{st.connector}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[10px]">POWER</span>
                        <span className="text-cyan-300 font-semibold">{st.powerKw} kW</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[10px]">PRICE</span>
                        <span className="text-emerald-300 font-semibold">₹{st.pricePerKwh}/kWh</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[10px]">REPORTS</span>
                        <span className="text-slate-300">
                          🟢 {st.reportsCount.working} | 🔴 {st.reportsCount.faulty}/
                          {BROKEN_REPORT_THRESHOLD}
                        </span>
                      </div>
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
                      <span className="text-[11px] text-slate-500">
                        State managed by maintenance team
                      </span>

                      <div className="flex items-center gap-2">
                        <span className="text-slate-400 text-[10px]">Feedback:</span>
                        <button
                          type="button"
                          onClick={() => handleDriverReport(st.id, true)}
                          className="px-2 py-1 rounded bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 text-[10px] border border-emerald-500/30"
                        >
                          👍 Worked
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDriverReport(st.id, false)}
                          className="px-2 py-1 rounded bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-[10px] border border-rose-500/30"
                        >
                          👎 Broken ({st.reportsCount.faulty}/{BROKEN_REPORT_THRESHOLD})
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
              {filteredStations.length > listLimit && (
                <div className="pt-2 text-center">
                  <button
                    type="button"
                    onClick={() => setListLimit((n) => n + PAGE_SIZE)}
                    className="px-4 py-2 rounded-xl bg-slate-900 border border-slate-800 hover:border-emerald-500/50 text-xs text-slate-200 font-medium"
                  >
                    Show more stations ({filteredStations.length - listLimit} remaining)
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Agent & Tickets */}
          <div className="lg:col-span-5 space-y-6">
            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-6 flex flex-col justify-between min-h-[420px]">
              <div>
                <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
                  <div>
                    <span className="text-xs font-mono uppercase text-indigo-400">
                      Zia Agent · GPS Rerouter
                    </span>
                    <h2 className="text-base font-semibold text-white mt-0.5">
                      GPS-Tracked EV Assistant
                    </h2>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                    Online
                  </span>
                </div>

                <div className="space-y-3 max-h-[260px] overflow-y-auto pr-1 text-xs">
                  {chatMessages.map((msg, i) => (
                    <div
                      key={i}
                      className={`p-3.5 rounded-xl leading-relaxed ${
                        msg.role === "user"
                          ? "bg-indigo-600/20 border border-indigo-500/30 text-indigo-100 ml-6"
                          : "bg-slate-950 border border-slate-800 text-slate-200 mr-4"
                      }`}
                    >
                      <div className="font-semibold text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                        {msg.role === "user" ? "EV Driver" : "Zia Agent ⚡"}
                      </div>
                      <div className="whitespace-pre-wrap">{msg.content}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex flex-wrap gap-1.5 mt-4">
                  {[
                    "Nearest CCS2 charger",
                    "Nearest Type 2 charger",
                    "Any Tesla Supercharger nearby?",
                    "Show faulty stations",
                  ].map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => sendAgentMessage(q)}
                      className="px-2.5 py-1 rounded-full bg-slate-950 border border-slate-800 text-[10px] text-slate-300 hover:border-indigo-500/50 hover:text-indigo-300"
                    >
                      {q}
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={handleSendMessage}
                  className="mt-3 pt-3 border-t border-slate-800 flex gap-2"
                >
                  <input
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder={
                      selectedConnector === "All"
                        ? "Ask agent to find the nearest working charger..."
                        : `Ask agent to find closest ${selectedConnector}...`
                    }
                    className="flex-1 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs whitespace-nowrap"
                  >
                    Ask Agent
                  </button>
                </form>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-900 border border-slate-800 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-mono uppercase text-amber-400">
                    YOUR REPORTS
                  </span>
                  <h3 className="text-base font-semibold text-white mt-0.5">
                    My Raised Tickets ({myTickets.length})
                  </h3>
                </div>
                <span className="text-xs font-mono text-slate-400 bg-slate-800 px-2 py-0.5 rounded border border-slate-700">
                  Read-only
                </span>
              </div>

              {myTickets.length === 0 ? (
                <p className="text-xs text-slate-500">
                  You haven&apos;t raised any tickets yet. Report a broken charger from within{" "}
                  {REPORT_RADIUS_M} m to open one.
                </p>
              ) : (
                <div className="space-y-3 max-h-[280px] overflow-y-auto pr-1">
                  {myTickets.map((t) => {
                    const closedLabel = t.closedAt
                      ? new Date(t.closedAt).toLocaleString()
                      : "";
                    return (
                      <div
                        key={t.id}
                        title={ticketRaiserLabel(t)}
                        className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-white">{t.stationName}</span>
                          <span
                            className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                              t.status === "Open"
                                ? "bg-rose-500/20 text-rose-300 border-rose-500/30"
                                : t.status === "In Progress"
                                ? "bg-amber-500/20 text-amber-300 border-amber-500/30"
                                : "bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                            }`}
                          >
                            {t.status}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400">{t.issue}</div>
                        <div className="text-[10px] text-slate-500">
                          {ticketRaiserLabel(t)}
                        </div>
                        <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 pt-1 border-t border-slate-900">
                          <span>
                            ID: {t.id} • {t.source}
                          </span>
                          <span>{t.status === "Resolved" && closedLabel ? closedLabel : t.time}</span>
                        </div>
                        {t.status === "Resolved" && (
                          <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 p-2 text-[10px] text-emerald-200 leading-relaxed">
                            🙌 Thank you! Your report helped us fix this charger — the ticket is
                            closed.
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <p className="text-[10px] text-slate-500 leading-relaxed">
                Only tickets you raised are shown here. Broken reports count toward a ticket
                when sent from within {REPORT_RADIUS_M} m of the charger (
                {BROKEN_REPORT_THRESHOLD} reports open a repair ticket). Only the maintenance
                team can update ticket or station states.
              </p>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-900 py-6 text-center text-xs text-slate-500">
        EV Charging Station Finder &amp; Zia Agent • Zoho Developer Community Hackathon 2026
        <br />
        Live GPS by browser Geolocation • Map tiles © Esri •{" "}
        <Link href="/maintenance" className="underline hover:text-slate-300">
          Maintenance console
        </Link>
      </footer>

      {reportPopup && (
        <ReportPopup popup={reportPopup} onClose={() => setReportPopup(null)} />
      )}
    </div>
  );
}
