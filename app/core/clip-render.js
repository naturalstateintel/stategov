/* SG.clipRender: client-side zero-cost WebCodecs MP4 exporter for StateGov Clip Studio.
   Composites WYSIWYG Broadcast and Editorial cards at 30fps on Canvas2D, encodes H.264 with
   WebCodecs VideoEncoder, preserves lossless AAC via HTTP Range ISO BMFF demux (with WebAudio
   + AudioEncoder fallback), and muxes faststart MP4s in memory via vendored Mp4Muxer. */
(function () {
  "use strict";
  const SG = (window.SG = window.SG || {});
  const CR = (SG.clipRender = {});

  const FPS = 30;
  const FRAME_US = Math.round(1000000 / FPS);
  const KEYFRAME_INTERVAL = FPS * 2;
  const MAX_QUEUE = 8;
  const MAX_RANGE_TOTAL_BYTES = 24 * 1024 * 1024;
  const MAX_FALLBACK_AUDIO_BYTES = 32 * 1024 * 1024;
  const MAX_FALLBACK_AUDIO_SEC = 180;
  const MAX_FALLBACK_CHANNELS = 8;
  const MAX_FALLBACK_PCM_SAMPLES = 48000 * MAX_FALLBACK_AUDIO_SEC;
  const MAX_FALLBACK_PCM_BYTES = MAX_FALLBACK_PCM_SAMPLES * 2 * 4;

  const LAYOUT_BASE = {
    tall: { cw: 360, ch: 640, w: 1080, h: 1920, w720: 720, h720: 1280 },
    wide: { cw: 640, ch: 360, w: 1920, h: 1080, w720: 1280, h720: 720 },
    square: { cw: 480, ch: 480, w: 1080, h: 1080, w720: 720, h720: 720 },
  };

  const VIDEO_PROFILES = [
    { codec: "avc1.640028", hd: true },
    { codec: "avc1.4d0028", hd: true },
    { codec: "avc1.420028", hd: true },
    { codec: "avc1.42001f", hd: false },
  ];

  let _probePromise = null;

  const makeError = (code, message) => {
    const err = new Error(message || code);
    err.code = code;
    if (code === "aborted") err.name = "AbortError";
    return err;
  };

  const checkAbort = (signal) => {
    if (signal && signal.aborted) throw makeError("aborted", "Export cancelled");
  };

  const clamp = (v, lo, hi) => Math.min(Math.max(Number.isFinite(v) ? v : lo, lo), hi);

  const probeCapabilities = async () => {
    const out = {
      supported: false,
      videoCodec: null,
      hd: false,
      aacEncode: false,
      aacPassthrough: false,
    };
    if (
      typeof window.VideoEncoder !== "function" ||
      typeof window.VideoFrame !== "function" ||
      typeof window.AudioEncoder !== "function" ||
      typeof window.Mp4Muxer !== "object" ||
      !window.Mp4Muxer ||
      typeof window.Mp4Muxer.Muxer !== "function"
    ) {
      return out;
    }
    for (const p of VIDEO_PROFILES) {
      try {
        const res = await window.VideoEncoder.isConfigSupported({
          codec: p.codec,
          width: p.hd ? 1080 : 720,
          height: p.hd ? 1920 : 1280,
          bitrate: p.hd ? 4500000 : 2800000,
          framerate: FPS,
        });
        if (res && res.supported) {
          out.videoCodec = p.codec;
          out.hd = p.hd;
          break;
        }
      } catch (e) {
        /* try next H.264 profile */
      }
    }
    if (!out.videoCodec) return out;
    try {
      const aac = await window.AudioEncoder.isConfigSupported({
        codec: "mp4a.40.2",
        sampleRate: 48000,
        numberOfChannels: 2,
        bitrate: 128000,
      });
      out.aacEncode = !!(aac && aac.supported);
    } catch (e) {
      out.aacEncode = false;
    }
    out.aacPassthrough = typeof window.Mp4Muxer.Muxer.prototype.addAudioChunkRaw === "function";
    out.supported = !!(out.videoCodec && (out.aacEncode || out.aacPassthrough));
    return out;
  };

  CR.capabilities = async () => {
    if (window.__SG_DISABLE_CLIENT_RENDER__) {
      return { supported: false, disabled: true, videoCodec: null, hd: false, aacEncode: false, aacPassthrough: false };
    }
    if (!_probePromise) _probePromise = probeCapabilities();
    return _probePromise;
  };

  CR.supported = async () => {
    if (window.__SG_DISABLE_CLIENT_RENDER__) return false;
    const caps = await CR.capabilities();
    return !!caps.supported;
  };

  /* ---------- tokens.css palette reader (zero raw colour strings in JS) ---------- */
  const readPalette = (look) => {
    const root = document.documentElement;
    const host = document.createElement("div");
    host.style.position = "fixed";
    host.style.left = "-9999px";
    host.style.top = "-9999px";
    host.style.visibility = "hidden";
    host.style.pointerEvents = "none";

    const lightProbe = document.createElement("div");
    lightProbe.setAttribute("data-theme", "light");
    const darkProbe = document.createElement("div");
    darkProbe.setAttribute("data-theme", "dark");
    host.appendChild(lightProbe);
    host.appendChild(darkProbe);
    document.body.appendChild(host);

    const csRoot = getComputedStyle(root);
    const csLight = getComputedStyle(lightProbe);
    const csDark = getComputedStyle(darkProbe);
    const val = (cs, name) => String(cs.getPropertyValue(name) || "").trim();

    const p = {
      raisedLight: val(csLight, "--raised") || val(csRoot, "--raised"),
      inkLight: val(csLight, "--ink") || val(csRoot, "--ink"),
      ink2Light: val(csLight, "--ink2") || val(csRoot, "--ink2"),
      ruleLight: val(csLight, "--rule-strong") || val(csRoot, "--rule-strong"),
      spruceLight: val(csLight, "--spruce") || val(csRoot, "--spruce"),
      fieldPhoto: val(csDark, "--field-photo") || val(csRoot, "--field-photo"),
      fieldInk: val(csDark, "--field-ink") || val(csRoot, "--field-ink"),
      fieldWalnut: val(csDark, "--field-walnut") || val(csRoot, "--field-walnut"),
      fieldSlate: val(csDark, "--field-slate") || val(csRoot, "--field-slate"),
      onField: val(csDark, "--on-field") || val(csRoot, "--on-field"),
      onField2: val(csDark, "--on-field-2") || val(csRoot, "--on-field-2"),
      onFieldRule: val(csDark, "--on-field-rule") || val(csRoot, "--on-field-rule"),
      teal: val(csDark, "--teal") || val(csRoot, "--teal"),
      capsuleGlass: val(csDark, "--capsule-glass") || val(csRoot, "--capsule-glass"),
      capsuleEdge: val(csDark, "--capsule-edge") || val(csRoot, "--capsule-edge"),
      displayFont: val(csRoot, "--display-font") || val(csRoot, "--font"),
      bodyFont: val(csRoot, "--font"),
      monoFont: val(csRoot, "--mono") || val(csRoot, "--font"),
    };
    host.remove();

    const isPaper = look === "paper";
    const isWalnut = look === "walnut";
    return {
      ...p,
      look,
      cardBg: isPaper ? p.raisedLight : isWalnut ? p.fieldWalnut : p.fieldSlate,
      cardInk: isPaper ? p.inkLight : p.onField,
      cardInk2: isPaper ? p.ink2Light : p.onField2,
      cardRule: isPaper ? p.ruleLight : p.onFieldRule,
      cardMark: isPaper ? p.spruceLight : p.onField2,
      chyBg: isPaper ? p.raisedLight : isWalnut ? p.fieldWalnut : p.fieldSlate,
      chyInk: isPaper ? p.inkLight : p.onField,
      chyInk2: isPaper ? p.ink2Light : p.onField2,
      chyAccent: isPaper ? p.spruceLight : p.teal,
    };
  };

  /* ---------- exact framing math shared with surfaces/clip.js ---------- */
  const fClamp = (f) => ({
    zoom: clamp(f && f.zoom != null ? +f.zoom : 1, 1, 4),
    x: clamp(f && f.x != null ? +f.x : 0.5, 0, 1),
    y: clamp(f && f.y != null ? +f.y : 0, 0, 1),
  });

  const fPlace = (zw, zh, frame, ct) => {
    const f = fClamp(frame);
    const crop = clamp(ct || 0.74, 0.5, 1);
    const aspect = 16 / (9 * crop);
    const rw = Math.max(zw * f.zoom, zh * f.zoom * aspect);
    const rh = rw / aspect;
    return {
      left: -(rw - zw) * f.x,
      top: -(rh - zh) * f.y,
      width: rw,
      height: (rw * 9) / 16,
    };
  };

  /* ---------- ISO BMFF HTTP Range AAC extractor (zero-loss audio slice) ---------- */
  const readStr = (u8, off, len) => {
    let s = "";
    for (let i = 0; i < len && off + i < u8.length; i++) s += String.fromCharCode(u8[off + i]);
    return s;
  };

  const readU64 = (dv, off) => dv.getUint32(off) * 4294967296 + dv.getUint32(off + 4);

  const cancelBody = (res) => {
    try {
      if (res && res.body && typeof res.body.cancel === "function") res.body.cancel().catch(() => {});
    } catch (e) { /* ignore */ }
  };

  const readBodyBounded = async (res, maxBytes, signal) => {
    checkAbort(signal);
    const clHeader = res.headers.get("content-length");
    if (clHeader != null) {
      const cl = Number(clHeader);
      if (Number.isFinite(cl) && cl > maxBytes) {
        cancelBody(res);
        throw makeError("audio_bounds", "Source audio exceeds client memory limit");
      }
    }
    if (res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader();
      const parts = [];
      let received = 0;
      try {
        while (true) {
          checkAbort(signal);
          const { done, value } = await reader.read();
          if (done) break;
          if (!value || !value.byteLength) continue;
          received += value.byteLength;
          if (received > maxBytes) {
            await reader.cancel().catch(() => {});
            throw makeError("audio_bounds", "Source audio exceeds client memory limit");
          }
          parts.push(value);
        }
      } catch (e) {
        try { await reader.cancel(); } catch (ce) { /* ignore */ }
        throw e;
      }
      const out = new Uint8Array(received);
      let off = 0;
      for (const part of parts) {
        out.set(part, off);
        off += part.byteLength;
      }
      return out;
    }
    const ab = await res.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      throw makeError("audio_bounds", "Source audio exceeds client memory limit");
    }
    return new Uint8Array(ab);
  };

  const fetchRange = async (url, start, end, signal, budget) => {
    checkAbort(signal);
    if (start == null || end == null || end < start) {
      throw makeError("audio_bounds", "Invalid byte range");
    }
    const remaining = budget ? Math.max(0, budget.max - budget.used) : MAX_RANGE_TOTAL_BYTES;
    const requested = end - start + 1;
    if (requested > remaining) {
      throw makeError("audio_bounds", "Range read exceeds client memory limit");
    }
    const res = await fetch(url, { mode: "cors", headers: { Range: `bytes=${start}-${end}` }, signal });
    if (res.status !== 206) {
      cancelBody(res);
      if (res.status === 200) throw makeError("range_unsupported", "Server ignored Range request");
      throw makeError("audio_fetch", `HTTP ${res.status}`);
    }
    const u8 = await readBodyBounded(res, remaining, signal);
    if (budget) budget.used += u8.byteLength;
    let total = null;
    const cr = res.headers.get("content-range");
    if (cr) {
      const m = /\/(\d+)$/.exec(cr);
      if (m) total = Number(m[1]);
    }
    return { status: 206, data: u8, total };
  };

  const findBox = (u8, start, end, target) => {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let pos = start;
    while (pos + 8 <= end) {
      let size = dv.getUint32(pos);
      const type = readStr(u8, pos + 4, 4);
      let hdr = 8;
      if (size === 1) {
        if (pos + 16 > end) break;
        size = readU64(dv, pos + 8);
        hdr = 16;
      } else if (size === 0) {
        size = end - pos;
      }
      if (size < hdr || pos + size > end) break;
      if (type === target) return { start: pos, dataStart: pos + hdr, end: pos + size, size };
      pos += size;
    }
    return null;
  };

  const listBoxes = (u8, start, end, target) => {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const out = [];
    let pos = start;
    while (pos + 8 <= end) {
      let size = dv.getUint32(pos);
      const type = readStr(u8, pos + 4, 4);
      let hdr = 8;
      if (size === 1) {
        if (pos + 16 > end) break;
        size = readU64(dv, pos + 8);
        hdr = 16;
      } else if (size === 0) {
        size = end - pos;
      }
      if (size < hdr || pos + size > end) break;
      if (!target || type === target) out.push({ type, start: pos, dataStart: pos + hdr, end: pos + size, size });
      pos += size;
    }
    return out;
  };

  const parseEsds = (u8, start, end) => {
    /* esds full box: 4 bytes version+flags, then MPEG-4 descriptors */
    let pos = start + 4;
    let objectTypeIndication = null;
    let asc = null;
    const readLen = () => {
      let len = 0;
      for (let i = 0; i < 4 && pos < end; i++) {
        const b = u8[pos++];
        len = (len << 7) | (b & 0x7f);
        if (!(b & 0x80)) break;
      }
      return len;
    };
    while (pos + 2 <= end) {
      const tag = u8[pos++];
      const len = readLen();
      if (tag === 0x03) {
        pos += 2;
        if (pos >= end) break;
        const flags = u8[pos++];
        if (flags & 0x80) pos += 2;
        if (flags & 0x40) {
          if (pos >= end) break;
          pos += 1 + u8[pos];
        }
        if (flags & 0x20) pos += 2;
      } else if (tag === 0x04) {
        if (len < 13 || pos + 13 > end) break;
        objectTypeIndication = u8[pos];
        pos += 13;
      } else if (tag === 0x05) {
        if (len > 0 && pos + len <= end) asc = u8.slice(pos, pos + len);
        break;
      } else {
        pos += len;
      }
    }
    if (objectTypeIndication !== 0x40 || !asc || asc.byteLength < 2) return null;
    /* Parse full AudioSpecificConfig (ISO/IEC 14496-3) to reject backward-compatible HE-AAC (SBR / PS) */
    let bitPos = 0;
    const totalBits = asc.byteLength * 8;
    const readBits = (n) => {
      if (n <= 0 || bitPos + n > totalBits) return -1;
      let val = 0;
      for (let i = 0; i < n; i++) {
        const byteIdx = bitPos >> 3;
        const shift = 7 - (bitPos & 7);
        val = (val << 1) | ((asc[byteIdx] >> shift) & 1);
        bitPos++;
      }
      return val;
    };
    const audioObjectType = readBits(5);
    if (audioObjectType !== 2) return null;
    const freqIdx = readBits(4);
    if (freqIdx < 0) return null;
    if (freqIdx === 0x0f && readBits(24) < 0) return null;
    const chanCfg = readBits(4);
    if (chanCfg < 1 || chanCfg > 7) return null;
    /* GASpecificConfig */
    const frameLengthFlag = readBits(1);
    if (frameLengthFlag !== 0) return null;
    const dependsOnCoreCoder = readBits(1);
    if (dependsOnCoreCoder < 0) return null;
    if (dependsOnCoreCoder === 1 && readBits(14) < 0) return null;
    const extensionFlag = readBits(1);
    if (extensionFlag !== 0) return null;
    /* Reject sync extensions signaling SBR (5) or PS (29) */
    while (totalBits - bitPos >= 11) {
      const syncExt = readBits(11);
      if (syncExt === 0x2b7) {
        const extAot = readBits(5);
        if (extAot < 0 || extAot === 29) return null;
        if (extAot === 5) {
          const sbrPresent = readBits(1);
          if (sbrPresent !== 0) return null;
          continue;
        }
        return null;
      }
      if (syncExt === 0x548) {
        const psPresent = readBits(1);
        if (psPresent !== 0) return null;
        continue;
      }
      break;
    }
    return { objectTypeIndication, audioObjectType, asc };
  };

  /* S6: Verify decoded channel count, sample rate & provable max samples/packet for MP4 audio sample entries */
  const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
  const verifyAudioEntrySpec = (u8, entry, entryChannels, entryRate) => {
    const PCM_TYPES = { sowt: 1, twos: 1, fl32: 1, fl64: 1, lpcm: 1, "raw ": 1 };
    if (PCM_TYPES[entry.type]) {
      if (entryChannels < 1 || entryChannels > MAX_FALLBACK_CHANNELS) return null;
      if (!entryRate || entryRate < 8000 || entryRate > 192000) return null;
      return { channels: entryChannels, sampleRate: entryRate, maxSamplesPerPacket: 1 };
    }
    if (entry.type !== "mp4a") return null;
    const esdsBox = findBox(u8, entry.dataStart + 28, entry.end, "esds");
    if (!esdsBox || esdsBox.dataStart + 6 > esdsBox.end) return null;
    let pos = esdsBox.dataStart + 4;
    const end = esdsBox.end;
    let oti = null;
    let asc = null;
    const readLen = () => {
      let len = 0;
      for (let i = 0; i < 4 && pos < end; i++) {
        const b = u8[pos++];
        len = (len << 7) | (b & 0x7f);
        if (!(b & 0x80)) break;
      }
      return len;
    };
    while (pos + 2 <= end) {
      const tag = u8[pos++];
      const len = readLen();
      if (tag === 0x03) {
        pos += 2;
        if (pos >= end) break;
        const flags = u8[pos++];
        if (flags & 0x80) pos += 2;
        if (flags & 0x40) { if (pos >= end) break; pos += 1 + u8[pos]; }
        if (flags & 0x20) pos += 2;
      } else if (tag === 0x04) {
        if (len < 13 || pos + 13 > end) break;
        oti = u8[pos];
        pos += 13;
      } else if (tag === 0x05) {
        if (len > 0 && pos + len <= end) asc = u8.slice(pos, pos + len);
        break;
      } else {
        pos += len;
      }
    }
    if (oti === 0x69 || oti === 0x6b) {
      /* MPEG-1/2 Audio (MP3): always budget worst-case 2 channels, 1152 samples/packet, min valid 8 kHz if rate missing */
      const sr = (entryRate >= 8000 && entryRate <= 48000) ? entryRate : 8000;
      return { channels: 2, sampleRate: sr, maxSamplesPerPacket: 1152 };
    }
    if (oti === 0x40 && asc && asc.byteLength >= 2) {
      let bitPos = 0;
      const totalBits = asc.byteLength * 8;
      const readBits = (n) => {
        if (n <= 0 || bitPos + n > totalBits) return -1;
        let v = 0;
        for (let i = 0; i < n; i++) {
          v = (v << 1) | ((asc[bitPos >> 3] >> (7 - (bitPos & 7))) & 1);
          bitPos++;
        }
        return v;
      };
      const aot = readBits(5);
      /* Only accept AAC-LC (2), SBR (5), or PS (29) with provable <=2048 samples/packet */
      if (aot !== 2 && aot !== 5 && aot !== 29) return null;
      const freqIdx = readBits(4);
      if (freqIdx < 0) return null;
      let ascRate = 0;
      if (freqIdx === 0x0f) {
        ascRate = readBits(24);
      } else {
        ascRate = AAC_RATES[freqIdx] || 0;
      }
      if (!ascRate || ascRate < 8000 || ascRate > 192000) return null;
      const chanCfg = readBits(4);
      if (chanCfg < 1 || chanCfg > 7) return null;
      /* PS (29) upmixes mono to stereo; SBR/PS can double output frames per packet to 2048 */
      let ascChannels = chanCfg === 7 ? 8 : chanCfg;
      if (aot === 29) ascChannels = Math.max(ascChannels, 2);
      const ch = Math.max(entryChannels || 0, ascChannels, aot === 5 ? 2 : 0);
      if (ch < 1 || ch > MAX_FALLBACK_CHANNELS) return null;
      const maxSamplesPerPacket = (aot === 5 || aot === 29 || asc.byteLength > 2) ? 2048 : 1024;
      const sr = entryRate >= 8000 && entryRate <= 192000 ? Math.min(entryRate, ascRate) : ascRate;
      return { channels: ch, sampleRate: sr, maxSamplesPerPacket };
    }
    return null;
  };

  /* S6: Inspect downloaded MP4 moov audio track(s) for bounded PCM sample count & channel count at >=48kHz decode rate */
  const inspectAudioPcmBounds = (u8) => {
    if (!u8 || u8.byteLength < 16) return null;
    if (findBox(u8, 0, u8.byteLength, "moof")) return null;
    const moov = findBox(u8, 0, u8.byteLength, "moov");
    if (!moov || findBox(u8, moov.dataStart, moov.end, "mvex")) return null;
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const traks = listBoxes(u8, moov.dataStart, moov.end, "trak");
    let best = null;
    for (const trak of traks) {
      const mdia = findBox(u8, trak.dataStart, trak.end, "mdia");
      if (!mdia) continue;
      const hdlr = findBox(u8, mdia.dataStart, mdia.end, "hdlr");
      if (!hdlr || hdlr.dataStart + 12 > hdlr.end || readStr(u8, hdlr.dataStart + 8, 4) !== "soun") continue;

      const mdhd = findBox(u8, mdia.dataStart, mdia.end, "mdhd");
      if (!mdhd || mdhd.dataStart >= mdhd.end) return null;
      const mdVer = u8[mdhd.dataStart];
      let timescale = 0;
      let mdhdDuration = 0;
      if (mdVer === 1) {
        if (mdhd.dataStart + 32 > mdhd.end) return null;
        timescale = dv.getUint32(mdhd.dataStart + 20);
        mdhdDuration = readU64(dv, mdhd.dataStart + 24);
      } else {
        if (mdhd.dataStart + 20 > mdhd.end) return null;
        timescale = dv.getUint32(mdhd.dataStart + 12);
        mdhdDuration = dv.getUint32(mdhd.dataStart + 16);
      }
      if (!timescale || !Number.isFinite(timescale)) return null;

      const minf = findBox(u8, mdia.dataStart, mdia.end, "minf");
      const stbl = minf && findBox(u8, minf.dataStart, minf.end, "stbl");
      if (!stbl) return null;

      const stsd = findBox(u8, stbl.dataStart, stbl.end, "stsd");
      if (!stsd || stsd.dataStart + 16 > stsd.end) return null;
      const entryCount = dv.getUint32(stsd.dataStart + 4);
      if (entryCount !== 1) return null;
      const entries = listBoxes(u8, stsd.dataStart + 8, stsd.end);
      const entry = entries[0];
      if (!entry || entry.dataStart + 28 > entry.end) return null;
      const rawChannels = dv.getUint16(entry.dataStart + 16);
      const entryRate = dv.getUint32(entry.dataStart + 24) >>> 16;
      const spec = verifyAudioEntrySpec(u8, entry, rawChannels, entryRate);
      if (!spec) return null;
      const { channels, sampleRate, maxSamplesPerPacket } = spec;

      const stts = findBox(u8, stbl.dataStart, stbl.end, "stts");
      const stsz = findBox(u8, stbl.dataStart, stbl.end, "stsz");
      if (!stts || stts.dataStart + 8 > stts.end || !stsz || stsz.dataStart + 12 > stsz.end) return null;
      const stszCount = dv.getUint32(stsz.dataStart + 8);
      const sttsEntries = dv.getUint32(stts.dataStart + 4);
      if (!stszCount || !sttsEntries || stts.dataStart + 8 + sttsEntries * 8 > stts.end) return null;
      let sttsSamples = 0;
      let sttsTicks = 0;
      for (let i = 0; i < sttsEntries; i++) {
        const cnt = dv.getUint32(stts.dataStart + 8 + i * 8);
        const del = dv.getUint32(stts.dataStart + 12 + i * 8);
        sttsSamples += cnt;
        sttsTicks += cnt * del;
      }
      if (!sttsSamples || sttsSamples !== stszCount || !sttsTicks || !Number.isFinite(sttsTicks)) return null;
      const validMdhd = Number.isFinite(mdhdDuration) && mdhdDuration > 0 && mdhdDuration < 0x1fffffffffffff && mdhdDuration !== 0xffffffff;
      const totalTicks = validMdhd ? Math.max(sttsTicks, mdhdDuration) : sttsTicks;
      const containerDurSec = totalTicks / timescale;
      /* Provable upper bound from verified codec output per packet, scaled to >=48 kHz OfflineAudioContext */
      const packetDurSec = (stszCount * maxSamplesPerPacket) / sampleRate;
      const durationSec = Math.max(containerDurSec, packetDurSec);
      const effectiveRate = Math.max(sampleRate, 48000);
      const pcmFrames = Math.max(
        Math.ceil(durationSec * effectiveRate),
        Math.ceil(stszCount * maxSamplesPerPacket * Math.max(1, effectiveRate / sampleRate))
      );
      const pcmBytes = pcmFrames * channels * 4;
      if (!Number.isFinite(durationSec) || durationSec <= 0 || durationSec > MAX_FALLBACK_AUDIO_SEC) return null;
      if (!Number.isFinite(pcmFrames) || pcmFrames <= 0 || pcmFrames > MAX_FALLBACK_PCM_SAMPLES) return null;
      if (!Number.isFinite(pcmBytes) || pcmBytes <= 0 || pcmBytes > MAX_FALLBACK_PCM_BYTES) return null;
      if (!best || pcmBytes > best.pcmBytes) {
        best = { channels, sampleRate: effectiveRate, durationSec, pcmFrames, pcmBytes };
      }
    }
    return best;
  };

  const parseMvhdDurationSec = (moov, rootBox, dv) => {
    const mvhd = findBox(moov, rootBox.dataStart, rootBox.end, "mvhd");
    if (!mvhd || mvhd.dataStart >= mvhd.end) return { timescale: 1000, durationSec: null };
    const ver = moov[mvhd.dataStart];
    if (ver === 1) {
      if (mvhd.dataStart + 32 > mvhd.end) return { timescale: 1000, durationSec: null };
      const timescale = dv.getUint32(mvhd.dataStart + 20) || 1000;
      const dur = readU64(dv, mvhd.dataStart + 24);
      const valid = Number.isFinite(dur) && dur > 0 && dur < 0x1fffffffffffff;
      return { timescale, durationSec: valid ? dur / timescale : null };
    }
    if (mvhd.dataStart + 20 > mvhd.end) return { timescale: 1000, durationSec: null };
    const timescale = dv.getUint32(mvhd.dataStart + 12) || 1000;
    const dur = dv.getUint32(mvhd.dataStart + 16);
    const valid = dur > 0 && dur !== 0xffffffff;
    return { timescale, durationSec: valid ? dur / timescale : null };
  };

  const fetchMoovBox = async (url, signal, budget) => {
    let offset = 0;
    let total = null;
    for (let step = 0; step < 24; step++) {
      checkAbort(signal);
      if (total != null && offset >= total) break;
      const probeEnd = total != null ? Math.min(offset + 65535, total - 1) : offset + 65535;
      const r = await fetchRange(url, offset, probeEnd, signal, budget);
      if (r.total != null) total = r.total;
      const chunk = r.data;
      if (chunk.byteLength < 8) break;
      let pos = 0;
      let advanced = false;
      while (pos + 8 <= chunk.byteLength) {
        const dv = new DataView(chunk.buffer, chunk.byteOffset + pos, Math.min(16, chunk.byteLength - pos));
        let size = dv.getUint32(0);
        const type = readStr(chunk, pos + 4, 4);
        let hdr = 8;
        if (size === 1) {
          if (pos + 16 > chunk.byteLength) break;
          size = readU64(dv, 8);
          hdr = 16;
        } else if (size === 0) {
          size = total != null ? total - (offset + pos) : 0;
        }
        if (size < hdr) return null;
        if (type === "moov") {
          const absStart = offset + pos;
          const absEnd = absStart + size - 1;
          if (pos + size <= chunk.byteLength) {
            return { moov: chunk.slice(pos, pos + size) };
          }
          const moovRes = await fetchRange(url, absStart, absEnd, signal, budget);
          return { moov: moovRes.data };
        }
        if (pos + size <= chunk.byteLength) {
          pos += size;
        } else {
          offset = offset + pos + size;
          advanced = true;
          break;
        }
      }
      if (!advanced) {
        if (pos === 0) break;
        offset += pos;
      }
    }
    return null;
  };

  const parseAudioTrackFromMoov = (moov) => {
    const dv = new DataView(moov.buffer, moov.byteOffset, moov.byteLength);
    const rootBox = findBox(moov, 0, moov.byteLength, "moov");
    if (!rootBox) return null;
    const mvhdInfo = parseMvhdDurationSec(moov, rootBox, dv);
    const movieTimescale = mvhdInfo.timescale || 1000;
    const durationSec = mvhdInfo.durationSec;

    const traks = listBoxes(moov, rootBox.dataStart, rootBox.end, "trak");
    let hasAudioTrack = false;
    for (const trak of traks) {
      const mdia = findBox(moov, trak.dataStart, trak.end, "mdia");
      if (!mdia) continue;
      const hdlr = findBox(moov, mdia.dataStart, mdia.end, "hdlr");
      if (!hdlr || readStr(moov, hdlr.dataStart + 8, 4) !== "soun") continue;
      hasAudioTrack = true;

      const mdhd = findBox(moov, mdia.dataStart, mdia.end, "mdhd");
      if (!mdhd) continue;
      const mdVer = moov[mdhd.dataStart];
      const timescale = mdVer === 1 ? dv.getUint32(mdhd.dataStart + 20) : dv.getUint32(mdhd.dataStart + 12);
      if (!timescale) continue;

      let editMediaOffset = 0;
      let editDelayUs = 0;
      const edts = findBox(moov, trak.dataStart, trak.end, "edts");
      if (edts) {
        const elst = findBox(moov, edts.dataStart, edts.end, "elst");
        if (elst && elst.dataStart + 8 <= elst.end) {
          const ev = moov[elst.dataStart];
          const count = dv.getUint32(elst.dataStart + 4);
          let p = elst.dataStart + 8;
          for (let i = 0; i < count; i++) {
            const segDur = ev === 1 ? readU64(dv, p) : dv.getUint32(p);
            p += ev === 1 ? 8 : 4;
            const mediaTime = ev === 1 ? (dv.getInt32(p) * 4294967296 + dv.getUint32(p + 4)) : dv.getInt32(p);
            p += ev === 1 ? 8 : 4;
            p += 4;
            if (mediaTime < 0) {
              editDelayUs += (segDur / Math.max(1, movieTimescale)) * 1000000;
            } else {
              editMediaOffset = mediaTime;
              break;
            }
          }
        }
      }

      const minf = findBox(moov, mdia.dataStart, mdia.end, "minf");
      const stbl = minf && findBox(moov, minf.dataStart, minf.end, "stbl");
      if (!stbl) continue;

      const stsd = findBox(moov, stbl.dataStart, stbl.end, "stsd");
      if (!stsd || stsd.dataStart + 8 >= stsd.end) continue;
      const mp4a = findBox(moov, stsd.dataStart + 8, stsd.end, "mp4a");
      if (!mp4a) continue;

      const numberOfChannels = dv.getUint16(mp4a.dataStart + 16) || 2;
      const sampleRate = (dv.getUint32(mp4a.dataStart + 24) >>> 16) || timescale || 48000;
      const esdsBox = findBox(moov, mp4a.dataStart + 28, mp4a.end, "esds");
      const esds = esdsBox ? parseEsds(moov, esdsBox.dataStart, esdsBox.end) : null;
      if (!esds) continue;
      const asc = esds.asc;

      const stts = findBox(moov, stbl.dataStart, stbl.end, "stts");
      const stsc = findBox(moov, stbl.dataStart, stbl.end, "stsc");
      const stsz = findBox(moov, stbl.dataStart, stbl.end, "stsz");
      const stco = findBox(moov, stbl.dataStart, stbl.end, "stco");
      const co64 = !stco ? findBox(moov, stbl.dataStart, stbl.end, "co64") : null;
      if (!stts || !stsc || !stsz || (!stco && !co64)) continue;

      /* sample sizes */
      const uniformSize = dv.getUint32(stsz.dataStart + 4);
      const sampleCount = dv.getUint32(stsz.dataStart + 8);
      const sizes = new Uint32Array(sampleCount);
      if (uniformSize > 0) {
        sizes.fill(uniformSize);
      } else {
        for (let i = 0; i < sampleCount; i++) sizes[i] = dv.getUint32(stsz.dataStart + 12 + i * 4);
      }

      /* sample durations */
      const sttsEntries = dv.getUint32(stts.dataStart + 4);
      const durations = new Uint32Array(sampleCount);
      let si = 0;
      for (let i = 0; i < sttsEntries && si < sampleCount; i++) {
        const cnt = dv.getUint32(stts.dataStart + 8 + i * 8);
        const del = dv.getUint32(stts.dataStart + 12 + i * 8);
        for (let j = 0; j < cnt && si < sampleCount; j++) durations[si++] = del;
      }

      /* chunk offsets */
      const chunkBox = stco || co64;
      const chunkCount = dv.getUint32(chunkBox.dataStart + 4);
      const chunkOffsets = new Array(chunkCount);
      for (let i = 0; i < chunkCount; i++) {
        chunkOffsets[i] = stco ? dv.getUint32(stco.dataStart + 8 + i * 4) : readU64(dv, co64.dataStart + 8 + i * 8);
      }

      /* sample-to-chunk runs */
      const stscEntries = dv.getUint32(stsc.dataStart + 4);
      const stscList = [];
      for (let i = 0; i < stscEntries; i++) {
        stscList.push({
          firstChunk: dv.getUint32(stsc.dataStart + 8 + i * 12),
          samplesPerChunk: dv.getUint32(stsc.dataStart + 12 + i * 12),
        });
      }

      const offsets = new Array(sampleCount);
      let sampleIdx = 0;
      for (let r = 0; r < stscList.length && sampleIdx < sampleCount; r++) {
        const firstChunk = stscList[r].firstChunk;
        const nextFirst = r + 1 < stscList.length ? stscList[r + 1].firstChunk : chunkCount + 1;
        const spc = stscList[r].samplesPerChunk;
        for (let c = firstChunk; c < nextFirst && c <= chunkCount && sampleIdx < sampleCount; c++) {
          let byteOff = chunkOffsets[c - 1];
          for (let k = 0; k < spc && sampleIdx < sampleCount; k++) {
            offsets[sampleIdx] = byteOff;
            byteOff += sizes[sampleIdx];
            sampleIdx++;
          }
        }
      }

      return {
        hasAudioTrack: true,
        durationSec,
        track: {
          timescale,
          sampleRate,
          numberOfChannels,
          description: asc,
          sampleCount,
          sizes,
          durations,
          offsets,
          editMediaOffset,
          editDelayUs,
        },
      };
    }
    return { hasAudioTrack, durationSec, track: null };
  };

  const extractAacSlice = async (url, startMs, endMs, signal) => {
    const budget = { used: 0, max: MAX_RANGE_TOTAL_BYTES };
    try {
      const found = await fetchMoovBox(url, signal, budget);
      if (!found || !found.moov) return { hasAudio: true, slice: null, error: "moov_unavailable", durationSec: null };
      const parsed = parseAudioTrackFromMoov(found.moov);
      if (!parsed) return { hasAudio: true, slice: null, error: "moov_invalid", durationSec: null };
      const durationSec = parsed.durationSec != null ? parsed.durationSec : null;
      if (!parsed.hasAudioTrack) return { hasAudio: false, slice: null, error: null, durationSec };
      const track = parsed.track;
      if (!track || !track.sampleCount) {
        const audioBounds = inspectAudioPcmBounds(found.moov);
        return { hasAudio: true, slice: null, error: "audio_not_aac", durationSec, audioBounds };
      }

      const startUs = startMs * 1000;
      const endUs = endMs * 1000;
      const selected = [];
      let ptsTicks = -track.editMediaOffset;
      for (let i = 0; i < track.sampleCount; i++) {
        const durTicks = track.durations[i] || 1024;
        const sUs = (ptsTicks / track.timescale) * 1000000 + track.editDelayUs;
        const dUs = (durTicks / track.timescale) * 1000000;
        const eUs = sUs + dUs;
        if (eUs > startUs && sUs < endUs && track.sizes[i] > 0) {
          selected.push({
            offset: track.offsets[i],
            size: track.sizes[i],
            sUs,
            dUs,
          });
        }
        ptsTicks += durTicks;
        if (sUs > endUs) break;
      }
      if (!selected.length) return { hasAudio: true, slice: null, error: "audio_slice_empty", durationSec };

      const minByte = selected.reduce((m, x) => Math.min(m, x.offset), Infinity);
      const maxByte = selected.reduce((m, x) => Math.max(m, x.offset + x.size), 0);
      checkAbort(signal);
      const r = await fetchRange(url, minByte, maxByte - 1, signal, budget);
      const sliceBuf = r.data;
      const baseOffset = minByte;

      const baseUs = selected[0].sUs;
      const chunks = [];
      for (const s of selected) {
        const rel = s.offset - baseOffset;
        if (rel < 0 || rel + s.size > sliceBuf.byteLength) continue;
        chunks.push({
          data: sliceBuf.subarray(rel, rel + s.size),
          timestampUs: Math.max(0, Math.round(s.sUs - baseUs)),
          durationUs: Math.max(1, Math.round(s.dUs)),
        });
      }
      if (!chunks.length) return { hasAudio: true, slice: null, error: "audio_slice_empty", durationSec };
      return {
        hasAudio: true,
        durationSec,
        slice: {
          codec: "aac",
          sampleRate: track.sampleRate,
          numberOfChannels: track.numberOfChannels,
          description: track.description,
          chunks,
        },
        error: null,
      };
    } catch (e) {
      if (e && e.name === "AbortError") throw e;
      return { hasAudio: true, slice: null, error: (e && e.code) || "audio_extract_failed", durationSec: null };
    }
  };

  /* ---------- bounded fallback WebAudio decode + AAC AudioEncoder ---------- */
  const prepareFallbackAudio = async (url, startMs, endMs, sourceDurationSec, signal) => {
    checkAbort(signal);
    if (sourceDurationSec != null && (!Number.isFinite(sourceDurationSec) || sourceDurationSec <= 0 || sourceDurationSec > MAX_FALLBACK_AUDIO_SEC)) {
      throw makeError("audio_fallback_too_long", `Source audio duration exceeds ${MAX_FALLBACK_AUDIO_SEC}s client decode cap`);
    }
    const res = await fetch(url, { mode: "cors", signal });
    if (!res.ok) {
      cancelBody(res);
      throw makeError("audio_fetch", `HTTP ${res.status}`);
    }
    const u8 = await readBodyBounded(res, MAX_FALLBACK_AUDIO_BYTES, signal);
    checkAbort(signal);
    const bounds = inspectAudioPcmBounds(u8);
    if (!bounds) {
      throw makeError("audio_fallback_unbounded", "Source audio sample or channel count is unknown or exceeds client decode cap");
    }
    const Ctx = window.OfflineAudioContext || window.AudioContext || window.webkitAudioContext;
    if (!Ctx) throw makeError("audio_decode", "WebAudio decode unavailable");
    const ctx = new Ctx(2, 48000, 48000);
    const ab = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
    const decoded = await ctx.decodeAudioData(ab);
    checkAbort(signal);

    const sr = decoded.sampleRate || 48000;
    const ch = Math.min(2, decoded.numberOfChannels || 1);
    const startFrame = Math.max(0, Math.floor((startMs / 1000) * sr));
    const endFrame = Math.min(decoded.length, Math.ceil((endMs / 1000) * sr));
    const totalFrames = Math.max(0, endFrame - startFrame);
    if (!totalFrames) throw makeError("audio_slice_empty", "No audio frames in clip range");
    return { decoded, sampleRate: sr, numberOfChannels: ch, startFrame, totalFrames };
  };

  const encodeFallbackAac = async (prepared, muxer, signal) => {
    const { decoded, sampleRate: sr, numberOfChannels: ch, startFrame, totalFrames } = prepared;
    let encErr = null;
    let muxedChunks = 0;
    const encoder = new window.AudioEncoder({
      output: (chunk, meta) => {
        muxedChunks++;
        muxer.addAudioChunk(chunk, meta);
      },
      error: (e) => { encErr = e; },
    });
    try {
      const aCfg = { codec: "mp4a.40.2", sampleRate: sr, numberOfChannels: ch, bitrate: 128000 };
      const chk = await window.AudioEncoder.isConfigSupported(aCfg);
      if (!chk || !chk.supported) throw makeError("audio_aac_required", "AAC AudioEncoder configuration unsupported");
      encoder.configure(aCfg);
      const blockSize = 1024;
      for (let off = 0; off < totalFrames; off += blockSize) {
        checkAbort(signal);
        if (encErr) throw encErr;
        const frames = Math.min(blockSize, totalFrames - off);
        const planar = new Float32Array(frames * ch);
        for (let c = 0; c < ch; c++) {
          const src = decoded.getChannelData(c);
          planar.set(src.subarray(startFrame + off, startFrame + off + frames), c * frames);
        }
        const ad = new window.AudioData({
          format: "f32-planar",
          sampleRate: sr,
          numberOfFrames: frames,
          numberOfChannels: ch,
          timestamp: Math.round((off / sr) * 1000000),
          data: planar,
        });
        try {
          encoder.encode(ad);
        } finally {
          ad.close();
        }
      }
      await encoder.flush();
      if (encErr) throw encErr;
      if (muxedChunks === 0) throw makeError("audio_encode_empty", "AAC encoder produced no audio frames");
    } finally {
      try { encoder.close(); } catch (e) { /* already closed */ }
    }
  };

  /* ---------- media helpers ---------- */
  const loadVideoElement = (url, signal) => new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.crossOrigin = "anonymous";
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    let settled = false;
    const clean = () => {
      v.onloadeddata = null;
      v.onerror = null;
      if (signal) signal.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      clean();
      try { v.pause(); v.removeAttribute("src"); v.load(); } catch (e) { /* ignore */ }
      reject(makeError("aborted", "Export cancelled"));
    };
    if (signal) {
      if (signal.aborted) { onAbort(); return; }
      signal.addEventListener("abort", onAbort, { once: true });
    }
    v.onloadeddata = () => {
      if (settled) return;
      settled = true;
      clean();
      resolve(v);
    };
    v.onerror = () => {
      if (settled) return;
      settled = true;
      clean();
      reject(makeError("video_load", "Source video failed to load for client export"));
    };
    v.src = url;
    v.load();
  });

  const seekVideo = (v, sec, signal) => new Promise((resolve, reject) => {
    checkAbort(signal);
    const target = clamp(sec, 0, Math.max(0, (v.duration || 999999) - 0.004));
    if (Math.abs(v.currentTime - target) < 0.004 && v.readyState >= 2) {
      resolve();
      return;
    }
    let settled = false;
    let timer = 0;
    const clean = () => {
      clearTimeout(timer);
      v.onseeked = null;
      v.onerror = null;
      if (signal) signal.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      clean();
      reject(makeError("aborted", "Export cancelled"));
    };
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
    v.onseeked = () => {
      if (settled) return;
      settled = true;
      clean();
      resolve();
    };
    v.onerror = () => {
      if (settled) return;
      settled = true;
      clean();
      reject(makeError("video_seek_error", `Source video failed during seek at ${target.toFixed(3)}s`));
    };
    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      clean();
      reject(makeError("seek_timeout", `Video seek timed out at ${target.toFixed(3)}s`));
    }, 3000);
    v.currentTime = target;
  });

  const loadPortrait = (url) => new Promise((resolve) => {
    if (!url) { resolve(null); return; }
    const img = new Image();
    img.crossOrigin = "anonymous";
    const done = (v) => { img.onload = null; img.onerror = null; resolve(v); };
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = 2; c.height = 2;
        const x = c.getContext("2d");
        x.drawImage(img, 0, 0, 2, 2);
        x.getImageData(0, 0, 1, 1);
        done(img);
      } catch (e) {
        done(null);
      }
    };
    img.onerror = () => done(null);
    img.src = url;
  });

  /* ---------- caption chunking matching SG.lane.clip.chunks ---------- */
  const CAP_CHARS = { tall: 24, wide: 46, square: 34 };
  const ABBR = new Set(["mr", "mrs", "ms", "dr", "sen", "rep", "st", "jr", "sr", "no", "vs", "gov", "lt", "gen", "hon"]);
  const isSentenceEnd = (text) => {
    const t = String(text || "").trim();
    if (!/[.?!]["'”’)\]]*$/.test(t)) return false;
    const n = t.toLowerCase().replace(/[^a-z0-9]/g, "");
    return !!n && !ABBR.has(n) && !(n.length === 1 && /[a-z]/.test(n));
  };
  /* Bold Highlight shows a few large words at a time (SG.lane.clip.CAP_CHARS_BOLD) */
  const CAP_CHARS_BOLD = { tall: 13, wide: 20, square: 16 };
  const chunkWords = (words, layout, bold) => {
    const max = (bold ? CAP_CHARS_BOLD : CAP_CHARS)[layout] || 24;
    const out = [];
    let s = -1, last = -1, len = 0;
    for (let i = 0; i < words.length; i++) {
      const w = String(words[i].w || "").trim();
      if (!w) continue;
      if (s >= 0 && len + 1 + w.length > max) { out.push([s, last]); s = -1; }
      if (s < 0) { s = i; len = w.length; } else len += 1 + w.length;
      last = i;
      if (isSentenceEnd(w) || (/[,;:]["”’)]*$/.test(w) && len > max * 0.55)) {
        out.push([s, i]);
        s = -1;
      }
    }
    if (s >= 0) out.push([s, last]);
    return out.length ? out : (words.length ? [[0, words.length - 1]] : []);
  };

  /* ---------- Canvas2D WYSIWYG drawing helpers ---------- */
  const roundRectPath = (ctx, x, y, w, h, r) => {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, rad);
    else {
      ctx.moveTo(x + rad, y);
      ctx.arcTo(x + w, y, x + w, y + h, rad);
      ctx.arcTo(x + w, y + h, x, y + h, rad);
      ctx.arcTo(x, y + h, x, y, rad);
      ctx.arcTo(x, y, x + w, y, rad);
      ctx.closePath();
    }
  };

  const drawVideoBox = (ctx, video, rx, ry, rw, rh, frame, ct, bg) => {
    ctx.save();
    ctx.fillStyle = bg;
    ctx.fillRect(rx, ry, rw, rh);
    ctx.beginPath();
    ctx.rect(rx, ry, rw, rh);
    ctx.clip();
    const box = fPlace(rw, rh, frame, ct);
    try {
      ctx.drawImage(video, rx + box.left, ry + box.top, box.width, box.height);
    } catch (e) {
      /* video frame not ready */
    }
    ctx.restore();
  };

  const drawWaveform = (ctx, x, y, w, h, tMs, speaking, color) => {
    const bars = 5;
    const gap = Math.max(2, Math.round(w * 0.08));
    const bw = Math.max(2, (w - gap * (bars - 1)) / bars);
    ctx.save();
    ctx.fillStyle = color;
    for (let i = 0; i < bars; i++) {
      const phase = tMs * 0.011 + i * 1.35;
      const energy = speaking ? 0.35 + 0.65 * Math.abs(Math.sin(phase) * Math.cos(phase * 0.63 + i)) : 0.18;
      const bh = Math.max(bw, h * energy);
      const bx = x + i * (bw + gap);
      const by = y + (h - bh) / 2;
      roundRectPath(ctx, bx, by, bw, bh, bw / 2);
      ctx.fill();
    }
    ctx.restore();
  };

  const drawPortraitBox = (ctx, img, name, x, y, size, radius, pal) => {
    ctx.save();
    roundRectPath(ctx, x, y, size, size, radius);
    ctx.clip();
    if (img) {
      const iw = img.naturalWidth || size;
      const ih = img.naturalHeight || size;
      const s = Math.max(size / iw, size / ih);
      const dw = iw * s, dh = ih * s;
      ctx.drawImage(img, x + (size - dw) * 0.5, y + (size - dh) * 0.2, dw, dh);
    } else {
      ctx.fillStyle = pal.fieldSlate;
      ctx.fillRect(x, y, size, size);
      const initials = String(name || "")
        .replace(/^(Rep|Sen)\.\s+/i, "")
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0].toUpperCase())
        .join("");
      if (initials) {
        ctx.fillStyle = pal.onField;
        ctx.font = `700 ${Math.round(size * 0.38)}px ${pal.bodyFont}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(initials, x + size / 2, y + size / 2);
      }
    }
    ctx.restore();
  };

  const drawBrandPill = (ctx, x, y, scale, pal, pillBg) => {
    const h = Math.round(28 * scale);
    const padX = Math.round(12 * scale);
    ctx.save();
    ctx.font = `700 ${Math.round(13 * scale)}px ${pal.bodyFont}`;
    const label = "StateGov";
    const tw = ctx.measureText(label).width;
    const dotR = Math.round(3.5 * scale);
    const gap = Math.round(7 * scale);
    const totalW = padX * 2 + dotR * 2 + gap + tw;
    if (pillBg) {
      ctx.fillStyle = pal.capsuleGlass;
      roundRectPath(ctx, x, y, totalW, h, h / 2);
      ctx.fill();
    }
    ctx.fillStyle = pal.teal;
    ctx.beginPath();
    ctx.arc(x + padX + dotR, y + h / 2, dotR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pillBg ? pal.onField : pal.cardInk;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x + padX + dotR * 2 + gap, y + h / 2 + 0.5 * scale);
    ctx.restore();
    return totalW;
  };

  const wrapWordTokens = (ctx, tokens, maxWidth) => {
    const lines = [];
    let cur = [];
    let curW = 0;
    const spW = ctx.measureText(" ").width;
    for (const tok of tokens) {
      const tw = ctx.measureText(tok.w).width;
      const nextW = cur.length ? curW + spW + tw : tw;
      if (cur.length && nextW > maxWidth) {
        lines.push({ tokens: cur, width: curW });
        cur = [{ ...tok, tw }];
        curW = tw;
      } else {
        cur.push({ ...tok, tw });
        curW = nextW;
      }
    }
    if (cur.length) lines.push({ tokens: cur, width: curW });
    return { lines, spW };
  };

  const truncateText = (ctx, text, maxW) => {
    const s = String(text || "").trim();
    if (!s || ctx.measureText(s).width <= maxW) return s;
    let lo = 0, hi = s.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (ctx.measureText(s.slice(0, mid) + "...").width <= maxW) lo = mid;
      else hi = mid - 1;
    }
    return s.slice(0, Math.max(1, lo)) + "...";
  };

  const drawBroadcastFrame = (ctx, W, H, scale, state, tMs) => {
    const { video, pal, layout, frame, ct, captionsOn, brandingOn, speaker, portrait, sourceLine, dayLabel, words, chunks } = state;
    const isWide = layout === "wide";

    /* 1. Full-bleed room video */
    drawVideoBox(ctx, video, 0, 0, W, H, frame, ct, pal.fieldPhoto);

    /* 2. Bottom gradient scrim */
    const scrimH = Math.round(H * (isWide ? 0.72 : 0.66));
    const grad = ctx.createLinearGradient(0, H - scrimH, 0, H);
    grad.addColorStop(0, "transparent");
    grad.addColorStop(0.55, pal.capsuleGlass);
    grad.addColorStop(1, pal.fieldPhoto);
    ctx.save();
    ctx.globalAlpha = 0.88;
    ctx.fillStyle = grad;
    ctx.fillRect(0, H - scrimH, W, scrimH);
    ctx.restore();

    /* 3. Top bar: brand pill + date */
    const pad = Math.round((isWide ? 24 : 18) * scale);
    if (brandingOn) drawBrandPill(ctx, pad, pad, scale, pal, true);
    if (dayLabel) {
      ctx.save();
      ctx.font = `600 ${Math.round(12 * scale)}px ${pal.bodyFont}`;
      ctx.fillStyle = pal.onField;
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.shadowColor = pal.fieldPhoto;
      ctx.shadowBlur = Math.round(8 * scale);
      ctx.fillText(dayLabel, W - pad, pad + Math.round(14 * scale));
      ctx.restore();
    }

    /* Active word & chunk */
    let activeIdx = -1;
    let lastSaid = -1;
    for (let i = 0; i < words.length; i++) {
      if (words[i].s <= tMs) {
        lastSaid = i;
        if (tMs < words[i].e + 220) activeIdx = i;
      }
    }
    const speaking = activeIdx >= 0;

    const hasSpeaker = !!(speaker && speaker.name);
    /* 4a. Bold Highlight: a few large words at a time, centred low in the frame, the word being said lit; the nameplate
       (when the clip carries one) is one quiet line under them */
    if (state.bold) {
      const baseY = Math.round(H * (isWide ? 0.86 : 0.8));
      let capBottom = baseY;
      if (hasSpeaker) {
        ctx.save();
        const text = [speaker.name, speaker.meta].filter(Boolean).join("  ·  ");
        const fs = Math.round(13 * scale), ph = Math.round(28 * scale), px = Math.round(12 * scale);
        ctx.font = `600 ${fs}px ${pal.bodyFont}`;
        const shown = truncateText(ctx, text, W - pad * 2 - px * 2);
        const tw = ctx.measureText(shown).width, bw = tw + px * 2;
        roundRectPath(ctx, (W - bw) / 2, baseY - ph, bw, ph, ph / 2);
        ctx.fillStyle = pal.capsuleGlass;
        ctx.fill();
        ctx.fillStyle = pal.onField;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(shown, W / 2, baseY - ph / 2);
        ctx.restore();
        capBottom = baseY - ph - Math.round(14 * scale);
      }
      if (captionsOn && chunks.length) {
        let chunkIdx = 0;
        const targetIdx = lastSaid >= 0 ? lastSaid : 0;
        for (let j = 0; j < chunks.length; j++) if (chunks[j][0] <= targetIdx) chunkIdx = j;
        const [c0, c1] = chunks[chunkIdx];
        const tokens = [];
        for (let i = c0; i <= c1; i++) {
          const w = String(words[i].w || "").trim();
          if (w) tokens.push({ i, w, s: words[i].s, e: words[i].e });
        }
        if (tokens.length) {
          ctx.save();
          const fs = Math.round((isWide ? 40 : 46) * scale);
          const lh = Math.round(fs * 1.16);
          ctx.font = `800 ${fs}px ${pal.displayFont}`;
          const { lines, spW } = wrapWordTokens(ctx, tokens, isWide ? Math.round(W * 0.8) : W - pad * 2);
          const topY = capBottom - lines.length * lh;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          lines.forEach((line, li) => {
            let cx = (W - line.width) / 2;
            const cy = topY + li * lh + lh / 2;
            line.tokens.forEach((tok, ti) => {
              ctx.save();
              if (tok.i === activeIdx) {
                const pX = Math.round(fs * 0.16), pH = Math.round(fs * 1.08);
                ctx.fillStyle = pal.onField;
                roundRectPath(ctx, cx - pX, cy - pH / 2, tok.tw + pX * 2, pH, Math.round(8 * scale));
                ctx.fill();
                ctx.fillStyle = pal.fieldPhoto;
              } else {
                ctx.globalAlpha = tok.s <= tMs ? 1 : 0.72;
                ctx.fillStyle = pal.onField;
                ctx.shadowColor = pal.fieldPhoto;
                ctx.shadowBlur = Math.round(14 * scale);
                ctx.shadowOffsetY = Math.round(2 * scale);
              }
              ctx.fillText(tok.w, cx, cy);
              ctx.restore();
              cx += tok.tw + (ti < line.tokens.length - 1 ? spW : 0);
            });
          });
          ctx.restore();
        }
      }
      return;
    }

    /* 4. Lower third + Captions */
    const botPad = Math.round((isWide ? 64 : 104) * scale);
    const chyH = hasSpeaker ? Math.round((isWide ? 64 : 74) * scale) : (sourceLine ? Math.round(36 * scale) : 0);

    const drawChyron = (yTop) => {
      if (!chyH) return;
      ctx.save();
      const maxChyW = W - pad * 2;
      const ptSize = Math.round((isWide ? 48 : 56) * scale);
      const waveW = Math.round(28 * scale);
      const ruleW = Math.round(4 * scale);
      const innerPad = Math.round(10 * scale);
      const gap = Math.round(12 * scale);

      let boxW = maxChyW;
      if (!hasSpeaker) {
        ctx.font = `600 ${Math.round(11 * scale)}px ${pal.bodyFont}`;
        const sw = ctx.measureText(String(sourceLine || "").toUpperCase()).width;
        boxW = Math.min(maxChyW, ruleW + innerPad * 2 + sw + gap + waveW + Math.round(12 * scale));
      } else {
        ctx.font = `700 ${Math.round((isWide ? 17 : 19) * scale)}px ${pal.bodyFont}`;
        const nw = ctx.measureText(speaker.name).width;
        ctx.font = `500 ${Math.round(13 * scale)}px ${pal.bodyFont}`;
        const mw = speaker.meta ? ctx.measureText(speaker.meta).width : 0;
        ctx.font = `600 ${Math.round(11 * scale)}px ${pal.bodyFont}`;
        const sw = sourceLine ? ctx.measureText(String(sourceLine).toUpperCase()).width : 0;
        const textW = Math.max(nw, mw, sw);
        boxW = Math.min(maxChyW, ruleW + innerPad + ptSize + gap + textW + gap + waveW + innerPad * 1.5);
      }

      const x0 = pad;
      roundRectPath(ctx, x0, yTop, boxW, chyH, Math.round(8 * scale));
      /* W106D: with no name the lower third is a quiet glass source line, never a white card with nothing on it */
      ctx.fillStyle = hasSpeaker ? pal.chyBg : pal.capsuleGlass;
      ctx.fill();

      /* left accent rule */
      ctx.save();
      roundRectPath(ctx, x0, yTop, boxW, chyH, Math.round(8 * scale));
      ctx.clip();
      ctx.fillStyle = pal.chyAccent;
      ctx.fillRect(x0, yTop, ruleW, chyH);
      ctx.restore();

      const waveX = x0 + boxW - innerPad - waveW;
      if (hasSpeaker) {
        const ptX = x0 + ruleW + innerPad;
        const ptY = yTop + Math.round((chyH - ptSize) / 2);
        drawPortraitBox(ctx, portrait, speaker.name, ptX, ptY, ptSize, Math.round(6 * scale), pal);

        const tx = ptX + ptSize + gap;
        const maxTxW = Math.max(40, waveX - tx - gap);
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        let cy = yTop + Math.round((speaker.meta ? 9 : 15) * scale);

        ctx.fillStyle = pal.chyInk;
        ctx.font = `700 ${Math.round((isWide ? 17 : 19) * scale)}px ${pal.bodyFont}`;
        ctx.fillText(truncateText(ctx, speaker.name, maxTxW), tx, cy);
        cy += Math.round((isWide ? 21 : 23) * scale);

        if (speaker.meta) {
          ctx.fillStyle = pal.chyInk2;
          ctx.font = `500 ${Math.round(13 * scale)}px ${pal.bodyFont}`;
          ctx.fillText(truncateText(ctx, speaker.meta, maxTxW), tx, cy);
          cy += Math.round(17 * scale);
        }
        if (sourceLine) {
          ctx.fillStyle = pal.chyInk2;
          ctx.font = `600 ${Math.round(10.5 * scale)}px ${pal.bodyFont}`;
          ctx.fillText(truncateText(ctx, String(sourceLine).toUpperCase(), maxTxW), tx, cy);
        }
      } else if (sourceLine) {
        const tx = x0 + ruleW + innerPad;
        const maxTxW = Math.max(40, waveX - tx - gap);
        ctx.fillStyle = pal.onField;
        ctx.font = `600 ${Math.round(11 * scale)}px ${pal.bodyFont}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(truncateText(ctx, String(sourceLine).toUpperCase(), maxTxW), tx, yTop + chyH / 2);
      }

      drawWaveform(ctx, waveX, yTop + Math.round((chyH - 20 * scale) / 2), waveW, Math.round(20 * scale), tMs, speaking, pal.chyAccent);
      ctx.restore();
    };

    const drawCaptions = (bottomY) => {
      if (!captionsOn || !chunks.length) return 0;
      let chunkIdx = 0;
      const targetIdx = lastSaid >= 0 ? lastSaid : 0;
      for (let j = 0; j < chunks.length; j++) {
        if (chunks[j][0] <= targetIdx) chunkIdx = j;
      }
      const [c0, c1] = chunks[chunkIdx];
      const tokens = [];
      for (let i = c0; i <= c1; i++) {
        const w = String(words[i].w || "").trim();
        if (w) tokens.push({ i, w, s: words[i].s, e: words[i].e });
      }
      if (!tokens.length) return 0;

      ctx.save();
      const fs = Math.round((isWide ? 20 : 30) * scale);
      const lh = Math.round(fs * (isWide ? 1.32 : 1.2));
      ctx.font = `${isWide ? "600" : "700"} ${fs}px ${isWide ? pal.bodyFont : pal.displayFont}`;
      const maxCapW = isWide ? Math.round(W * 0.86) : W - pad * 2;
      const { lines, spW } = wrapWordTokens(ctx, tokens, maxCapW);
      const blockH = lines.length * lh;
      const padV = isWide ? Math.round(8 * scale) : 0;
      const padH = isWide ? Math.round(16 * scale) : 0;
      const totalH = blockH + padV * 2;
      const topY = bottomY - totalH;

      if (isWide) {
        const widest = Math.min(maxCapW, Math.max(...lines.map((l) => l.width)));
        const bgW = widest + padH * 2;
        ctx.fillStyle = pal.capsuleGlass;
        roundRectPath(ctx, (W - bgW) / 2, topY, bgW, totalH, Math.round(8 * scale));
        ctx.fill();
      }

      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      lines.forEach((line, li) => {
        let cx = (W - line.width) / 2;
        const cy = topY + padV + li * lh + lh / 2;
        line.tokens.forEach((tok, ti) => {
          const isNow = tok.i === activeIdx;
          const isSaid = tok.s <= tMs;
          if (isNow) {
            const pX = Math.round(fs * 0.14);
            const pH = Math.round(fs * 1.12);
            ctx.save();
            ctx.fillStyle = pal.onField;
            roundRectPath(ctx, cx - pX, cy - pH / 2, tok.tw + pX * 2, pH, Math.round(6 * scale));
            ctx.fill();
            ctx.fillStyle = pal.fieldPhoto;
            ctx.fillText(tok.w, cx, cy);
            ctx.restore();
          } else {
            ctx.save();
            ctx.globalAlpha = isSaid ? 1 : 0.62;
            ctx.fillStyle = pal.onField;
            if (!isWide) {
              ctx.shadowColor = pal.fieldPhoto;
              ctx.shadowBlur = Math.round(10 * scale);
              ctx.shadowOffsetY = Math.round(2 * scale);
            }
            ctx.fillText(tok.w, cx, cy);
            ctx.restore();
          }
          cx += tok.tw + (ti < line.tokens.length - 1 ? spW : 0);
        });
      });
      ctx.restore();
      return totalH;
    };

    if (isWide) {
      /* 16:9: captions at the bottom, lower third just above */
      const capH = drawCaptions(H - botPad);
      const chyY = H - botPad - (capH ? capH + Math.round(12 * scale) : 0) - chyH;
      drawChyron(chyY);
    } else {
      /* 9:16: lower third at the bottom, captions above it */
      const chyY = H - botPad - chyH;
      drawChyron(chyY);
      const capBottom = chyH ? chyY - Math.round(18 * scale) : H - botPad;
      drawCaptions(capBottom);
    }
  };

  const drawEditorialFrame = (ctx, W, H, scale, state, tMs) => {
    const { video, pal, layout, roomVideo, frame, ct, brandingOn, speaker, portrait, sourceLine, dayLabel, words } = state;
    const isWide = layout === "wide";
    const isSquare = layout === "square";
    const showVideo = roomVideo !== false;

    /* 1. Card background */
    ctx.fillStyle = pal.cardBg;
    ctx.fillRect(0, 0, W, H);

    /* 2. Room video slot */
    let bodyX = 0, bodyY = 0, bodyW = W, bodyH = H;
    const footerH = Math.round(56 * scale);
    if (showVideo) {
      if (isWide) {
        const vw = Math.round(W * 0.46);
        drawVideoBox(ctx, video, 0, 0, vw, H - footerH, frame, ct, pal.fieldPhoto);
        bodyX = vw;
        bodyW = W - vw;
        bodyH = H - footerH;
      } else {
        const vh = Math.round((isSquare ? 200 : 300) * scale);
        drawVideoBox(ctx, video, 0, 0, W, vh, frame, ct, pal.fieldPhoto);
        bodyY = vh;
        bodyH = H - vh - footerH;
      }
    } else {
      bodyH = H - footerH;
    }

    /* 3. Body: accent bar, fitted verbatim quote, speaker row */
    const padX = Math.round(24 * scale);
    const padY = Math.round(22 * scale);
    const innerX = bodyX + padX;
    const innerW = bodyW - padX * 2;
    let curY = bodyY + padY;

    /* Accent bar */
    const barW = Math.round(44 * scale);
    const barH = Math.round(4 * scale);
    ctx.fillStyle = pal.cardMark;
    roundRectPath(ctx, innerX, curY, barW, barH, barH / 2);
    ctx.fill();
    curY += barH + Math.round(16 * scale);

    /* Speaker row height reservation */
    const hasSpeaker = !!(speaker && speaker.name);
    const spkH = hasSpeaker ? Math.round(52 * scale) : 0;
    const quoteAvailH = Math.max(Math.round(60 * scale), bodyY + bodyH - padY - spkH - (hasSpeaker ? Math.round(16 * scale) : 0) - curY);

    /* Active word */
    let activeIdx = -1;
    for (let i = 0; i < words.length; i++) {
      if (words[i].s <= tMs && tMs < words[i].e + 220) activeIdx = i;
    }
    const speaking = activeIdx >= 0;

    /* Fit quote text */
    const tokens = words.map((w, i) => ({ i, w: String(w.w || "").trim(), s: w.s, e: w.e })).filter((x) => x.w);
    const steps = !showVideo ? [38, 32, 28, 24, 20, 17, 15] : isWide ? [26, 22, 19, 17, 15, 13] : [30, 26, 22, 19, 17, 15];
    let chosenFs = Math.round(steps[steps.length - 1] * scale);
    let layoutRes = { lines: [], spW: 0 };
    for (const s of steps) {
      const fs = Math.round(s * scale);
      const lh = Math.round(fs * 1.24);
      ctx.font = `700 ${fs}px ${pal.displayFont}`;
      const r = wrapWordTokens(ctx, tokens, innerW);
      if (r.lines.length * lh <= quoteAvailH || s === steps[steps.length - 1]) {
        chosenFs = fs;
        layoutRes = r;
        break;
      }
    }

    const lh = Math.round(chosenFs * 1.24);
    const maxLines = Math.max(1, Math.floor(quoteAvailH / lh));
    const drawLines = layoutRes.lines.slice(0, maxLines);
    const textTop = !showVideo ? curY + Math.max(0, (quoteAvailH - drawLines.length * lh) / 2) : curY;

    ctx.save();
    ctx.font = `700 ${chosenFs}px ${pal.displayFont}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    drawLines.forEach((line, li) => {
      let cx = innerX;
      const baseline = textTop + li * lh + Math.round(chosenFs * 0.92);
      line.tokens.forEach((tok, ti) => {
        const isNow = tok.i === activeIdx;
        const isSaid = tok.s <= tMs;
        ctx.save();
        ctx.globalAlpha = isSaid ? 1 : 0.38;
        ctx.fillStyle = pal.cardInk;
        ctx.fillText(tok.w, cx, baseline);
        if (isNow) {
          ctx.fillStyle = pal.cardMark;
          ctx.fillRect(cx, baseline + Math.round(3 * scale), tok.tw, Math.max(2, Math.round(3 * scale)));
        }
        ctx.restore();
        cx += tok.tw + (ti < line.tokens.length - 1 ? layoutRes.spW : 0);
      });
    });
    ctx.restore();

    /* Speaker row */
    if (hasSpeaker) {
      const spkY = bodyY + bodyH - padY - spkH;
      const ptSize = Math.round(48 * scale);
      drawPortraitBox(ctx, portrait, speaker.name, innerX, spkY + Math.round((spkH - ptSize) / 2), ptSize, ptSize / 2, pal);
      const tx = innerX + ptSize + Math.round(12 * scale);
      const waveW = Math.round(28 * scale);
      const maxTxW = Math.max(40, innerX + innerW - tx - waveW - Math.round(10 * scale));
      ctx.save();
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = pal.cardInk;
      ctx.font = `700 ${Math.round(16 * scale)}px ${pal.bodyFont}`;
      ctx.fillText(truncateText(ctx, speaker.name, maxTxW), tx, spkY + Math.round((speaker.meta ? 6 : 15) * scale));
      if (speaker.meta) {
        ctx.fillStyle = pal.cardInk2;
        ctx.font = `500 ${Math.round(13 * scale)}px ${pal.bodyFont}`;
        ctx.fillText(truncateText(ctx, speaker.meta, maxTxW), tx, spkY + Math.round(27 * scale));
      }
      ctx.restore();
      drawWaveform(ctx, innerX + innerW - waveW, spkY + Math.round((spkH - 18 * scale) / 2), waveW, Math.round(18 * scale), tMs, speaking, pal.cardMark);
    }

    /* 4. Footer source bar */
    const footY = H - footerH;
    ctx.fillStyle = pal.cardRule;
    ctx.fillRect(0, footY, W, Math.max(1, Math.round(1 * scale)));

    const fPad = Math.round(20 * scale);
    const brandReserve = brandingOn ? Math.round(115 * scale) : 0;
    const srcMaxW = W - fPad * 2 - brandReserve;
    ctx.save();
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = pal.cardInk;
    ctx.font = `600 ${Math.round(12 * scale)}px ${pal.bodyFont}`;
    const line1 = sourceLine || "Arkansas General Assembly";
    ctx.fillText(truncateText(ctx, line1, srcMaxW), fPad, footY + Math.round((dayLabel ? 20 : 28) * scale));
    if (dayLabel) {
      ctx.fillStyle = pal.cardInk2;
      ctx.font = `500 ${Math.round(11 * scale)}px ${pal.bodyFont}`;
      ctx.fillText(truncateText(ctx, dayLabel, srcMaxW), fPad, footY + Math.round(37 * scale));
    }
    ctx.restore();

    if (brandingOn) {
      drawBrandPill(ctx, W - fPad - Math.round(104 * scale), footY + Math.round((footerH - 28 * scale) / 2), scale, pal, false);
    }
  };

  /* ---------- main exporter ---------- */
  CR.exportMp4 = async (opts, onProgress, signal) => {
    const tStart = performance.now();
    checkAbort(signal);
    const caps = await CR.capabilities();
    if (!caps.supported) throw makeError("unsupported", "Client MP4 export is not supported in this browser");

    const videoUrl = String((opts && opts.videoUrl) || "").trim();
    if (!videoUrl) throw makeError("missing_video", "No source video URL");

    const startMs = Math.max(0, Math.round(Number(opts.startMs) || 0));
    const endMs = Math.max(startMs + 500, Math.round(Number(opts.endMs) || startMs + 1000));
    const durationMs = endMs - startMs;

    const layout = LAYOUT_BASE[opts.layout] ? opts.layout : "tall";
    const style = layout === "square" || opts.style === "editorial" ? "editorial" : "broadcast";
    const look = opts.look === "walnut" || opts.look === "slate" ? opts.look : "paper";
    const captionsOn = opts.captions !== false && opts.captions !== "off";
    const brandingOn = opts.branding !== false && opts.branding !== "off";
    const roomVideo = style === "broadcast" ? true : (opts.roomVideo !== false && opts.roomVideo !== "off");
    const frame = fClamp(opts.frame);
    const ct = clamp(opts.chyronTop != null ? +opts.chyronTop : 0.74, 0.5, 1);

    const dims = LAYOUT_BASE[layout];
    const width = caps.hd ? dims.w : dims.w720;
    const height = caps.hd ? dims.h : dims.h720;
    const scale = width / dims.cw;

    const words = Array.isArray(opts.words) ? opts.words.filter((w) => w && String(w.w || "").trim()).map((w) => ({ ...w, e: Math.max(Number(w.e) || 0, (Number(w.s) || 0) + 1) })) : [];
    /* W106D: the named caption style. Bold Highlight rides on the broadcast engine with its own captions and nameplate */
    const bold = style === "broadcast" && opts.captionStyle === "bold";
    const chunks = chunkWords(words, layout, bold);
    const speaker = opts.speaker && opts.speaker.name ? opts.speaker : null;
    const sourceLine = String(opts.sourceLine || "").trim();
    const dayLabel = String(opts.dayLabel || "").trim();
    const filename = String(opts.filename || `stategov-clip-${layout}.mp4`);

    const report = (p) => {
      if (typeof onProgress === "function") {
        try { onProgress(clamp(p, 0, 1)); } catch (e) { /* caller unmounted */ }
      }
    };
    report(0.02);

    const pal = readPalette(look);
    const [video, portrait, aacResult] = await Promise.all([
      loadVideoElement(videoUrl, signal),
      loadPortrait(speaker && speaker.photoUrl),
      extractAacSlice(videoUrl, startMs, endMs, signal),
    ]);
    checkAbort(signal);

    let videoEncoder = null;
    try {
      const aacSlice = aacResult && aacResult.slice;
      const hasRawAac = !!(aacSlice && aacSlice.chunks.length);
      let preparedAudio = null;
      if (!hasRawAac && (!aacResult || aacResult.hasAudio)) {
        if (aacResult && aacResult.error === "audio_not_aac" && !aacResult.audioBounds) {
          throw makeError("audio_fallback_unbounded", "Source audio sample or channel count is unknown or exceeds client decode cap");
        }
        const mvhdDur = aacResult && Number.isFinite(aacResult.durationSec) && aacResult.durationSec > 0 ? aacResult.durationSec : null;
        const videoDur = video && Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null;
        if ((mvhdDur != null && mvhdDur > MAX_FALLBACK_AUDIO_SEC) ||
            (videoDur != null && videoDur > MAX_FALLBACK_AUDIO_SEC)) {
          throw makeError("audio_fallback_too_long", `Source audio duration exceeds ${MAX_FALLBACK_AUDIO_SEC}s client decode cap`);
        }
        if (!caps.aacEncode) {
          throw makeError((aacResult && aacResult.error) || "audio_aac_required", "AAC audio required for client MP4 export");
        }
        const sourceDurationSec = (mvhdDur != null || videoDur != null) ? Math.max(mvhdDur || 0, videoDur || 0) : null;
        preparedAudio = await prepareFallbackAudio(videoUrl, startMs, endMs, sourceDurationSec, signal);
        checkAbort(signal);
      }
      const muxAudio = hasRawAac
        ? { codec: "aac", numberOfChannels: aacSlice.numberOfChannels, sampleRate: aacSlice.sampleRate }
        : preparedAudio
          ? { codec: "aac", numberOfChannels: preparedAudio.numberOfChannels, sampleRate: preparedAudio.sampleRate }
          : undefined;

      const target = new window.Mp4Muxer.ArrayBufferTarget();
      const muxer = new window.Mp4Muxer.Muxer({
        target,
        video: { codec: "avc", width, height },
        audio: muxAudio,
        fastStart: "in-memory",
        firstTimestampBehavior: "offset",
      });

      let encErr = null;
      videoEncoder = new window.VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: (e) => { encErr = e; },
      });

      const bitrate = caps.hd ? 4800000 : 2800000;
      let configuredCodec = caps.videoCodec;
      const vCfg = {
        codec: configuredCodec,
        width,
        height,
        bitrate,
        framerate: FPS,
        avc: { format: "avc" },
      };
      const chk = await window.VideoEncoder.isConfigSupported(vCfg);
      if (!chk || !chk.supported) {
        for (const p of VIDEO_PROFILES) {
          const alt = await window.VideoEncoder.isConfigSupported({ ...vCfg, codec: p.codec });
          if (alt && alt.supported) { configuredCodec = p.codec; vCfg.codec = p.codec; break; }
        }
      }
      videoEncoder.configure(vCfg);

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d", { alpha: false });
      const drawState = {
        video,
        pal,
        layout,
        style,
        bold,
        roomVideo,
        frame,
        ct,
        captionsOn,
        brandingOn,
        speaker,
        portrait,
        sourceLine,
        dayLabel,
        words,
        chunks,
      };

      const totalFrames = Math.max(1, Math.round((durationMs / 1000) * FPS));
      let taintChecked = false;
      for (let i = 0; i < totalFrames; i++) {
        checkAbort(signal);
        if (encErr) throw encErr;
        const tMs = startMs + (i * 1000) / FPS;
        await seekVideo(video, tMs / 1000, signal);
        checkAbort(signal);

        if (style === "broadcast") drawBroadcastFrame(ctx, width, height, scale, drawState, tMs);
        else drawEditorialFrame(ctx, width, height, scale, drawState, tMs);

        if (!taintChecked) {
          taintChecked = true;
          try { ctx.getImageData(0, 0, 1, 1); } catch (e) { throw makeError("cors_tainted", "Source video blocked canvas read"); }
        }

        while (videoEncoder.encodeQueueSize > MAX_QUEUE) {
          checkAbort(signal);
          await new Promise((r) => setTimeout(r, 8));
        }

        const vf = new window.VideoFrame(canvas, {
          timestamp: i * FRAME_US,
          duration: FRAME_US,
        });
        try {
          videoEncoder.encode(vf, { keyFrame: i % KEYFRAME_INTERVAL === 0 });
        } finally {
          vf.close();
        }

        if (i % 2 === 0 || i === totalFrames - 1) {
          report(0.05 + ((i + 1) / totalFrames) * 0.85);
        }
      }

      checkAbort(signal);
      if (hasRawAac) {
        const meta = {
          decoderConfig: {
            codec: "mp4a.40.2",
            sampleRate: aacSlice.sampleRate,
            numberOfChannels: aacSlice.numberOfChannels,
            description: aacSlice.description,
          },
        };
        for (let i = 0; i < aacSlice.chunks.length; i++) {
          const c = aacSlice.chunks[i];
          muxer.addAudioChunkRaw(c.data, "key", c.timestampUs, c.durationUs, i === 0 ? meta : undefined);
        }
      } else if (preparedAudio) {
        await encodeFallbackAac(preparedAudio, muxer, signal);
      }
      report(0.95);

      checkAbort(signal);
      await videoEncoder.flush();
      if (encErr) throw encErr;
      muxer.finalize();
      report(1);

      const blob = new Blob([target.buffer], { type: "video/mp4" });
      const renderMs = Math.round(performance.now() - tStart);
      return {
        blob,
        filename,
        durationMs,
        width,
        height,
        renderMs,
        codec: {
          video: configuredCodec,
          audio: hasRawAac ? "aac-passthrough" : (preparedAudio ? "aac-encode" : "none"),
        },
      };
    } finally {
      if (videoEncoder) {
        try { if (videoEncoder.state !== "closed") videoEncoder.close(); } catch (e) { /* already closed */ }
      }
      try {
        video.pause();
        video.removeAttribute("src");
        video.load();
      } catch (e) { /* ignore */ }
    }
  };
})();
