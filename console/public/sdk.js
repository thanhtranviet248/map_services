/*! MapServices JS SDK v1 – bản đồ, tìm kiếm địa chỉ, chỉ đường qua API Gateway.
 *  <script src="https://<console>/sdk.js"></script>
 *  MapServices.init({ apiKey: 'mk_...' });
 *  const map = await MapServices.createMap('map', { center: [105.85, 21.03], zoom: 12 });
 */
(function (global) {
  'use strict';
  var SCRIPT = document.currentScript;
  var BASE = SCRIPT ? new URL('.', SCRIPT.src).href.replace(/\/$/, '') : '';
  var cfg = { apiKey: null, gateway: '__DEFAULT_GATEWAY__', language: 'vi', countrycodes: 'vn' };

  function MapServicesError(message, status, code, body) {
    var e = new Error(message); e.name = 'MapServicesError'; e.status = status; e.code = code; e.body = body; return e;
  }

  function init(opts) {
    opts = opts || {};
    if (!opts.apiKey) throw new Error('MapServices.init: thiếu apiKey');
    cfg.apiKey = opts.apiKey;
    if (opts.gateway) cfg.gateway = String(opts.gateway).replace(/\/$/, '');
    if (opts.language) cfg.language = opts.language;
    if (opts.countrycodes !== undefined) cfg.countrycodes = opts.countrycodes;
    return api;
  }
  function need() { if (!cfg.apiKey) throw new Error('Gọi MapServices.init({ apiKey }) trước'); }

  function withKey(url) {
    var u = new URL(url, location.href);
    if (!u.searchParams.has('apikey')) u.searchParams.set('apikey', cfg.apiKey);
    return u.toString();
  }

  function request(path, init) {
    need();
    init = init || {};
    var headers = Object.assign({ 'x-api-key': cfg.apiKey }, init.headers || {});
    if (init.body && typeof init.body !== 'string') { headers['content-type'] = 'application/json'; init.body = JSON.stringify(init.body); }
    return fetch(cfg.gateway + path, Object.assign({}, init, { headers: headers })).then(function (r) {
      return r.text().then(function (t) {
        var body; try { body = t ? JSON.parse(t) : null; } catch (_) { body = t; }
        if (!r.ok) {
          var msg = (body && (body.message || body.error)) || ('HTTP ' + r.status);
          var code = body && body.code;
          if (r.status === 401) msg = 'API key không hợp lệ hoặc đã bị thu hồi';
          else if (r.status === 403 && code === 'ORIGIN_NOT_ALLOWED') msg = 'Domain "' + (body.origin || location.host) + '" chưa được phép dùng key này – thêm domain trong Console';
          else if (r.status === 403 && code === 'KEY_DISABLED') msg = 'API key đang bị tạm khoá';
          else if (r.status === 429) msg = 'Vượt giới hạn số request/phút của gói';
          throw MapServicesError(msg, r.status, code, body);
        }
        return body;
      });
    });
  }

  // ---------- Bản đồ ----------
  var maplibreLoading;
  function loadMapLibre() {
    if (global.maplibregl) return Promise.resolve(global.maplibregl);
    if (maplibreLoading) return maplibreLoading;
    maplibreLoading = new Promise(function (resolve, reject) {
      var css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = BASE + '/vendor/maplibre-gl.css';
      document.head.appendChild(css);
      var s = document.createElement('script');
      s.src = BASE + '/vendor/maplibre-gl.js';
      s.onload = function () { resolve(global.maplibregl); };
      s.onerror = function () { reject(new Error('Không tải được MapLibre GL')); };
      document.head.appendChild(s);
    });
    return maplibreLoading;
  }

  function styleUrl(style) { return withKey(cfg.gateway + '/tiles/styles/' + (style || 'streets') + '/style.json'); }

  function createMap(container, opts) {
    need();
    opts = opts || {};
    return loadMapLibre().then(function (maplibregl) {
      var o = Object.assign({
        container: container, center: [105.85, 21.03], zoom: 11, attributionControl: true,
      }, opts);
      var style = o.style; delete o.style;
      o.style = style && typeof style === 'object' ? style : styleUrl(style);
      var userTransform = o.transformRequest;
      o.transformRequest = function (url, type) {
        var res = userTransform ? userTransform(url, type) : null;
        if (url.indexOf(cfg.gateway) === 0) return Object.assign({ url: withKey(url) }, res || {}, res && res.url ? { url: withKey(res.url) } : {});
        return res || { url: url };
      };
      var map = new maplibregl.Map(o);
      if (opts.navigation !== false) map.addControl(new maplibregl.NavigationControl(), 'top-right');
      return new Promise(function (resolve) { map.once('load', function () { resolve(map); }); });
    });
  }

  // ---------- Geocoding ----------
  function qs(obj) {
    var p = new URLSearchParams();
    Object.keys(obj).forEach(function (k) { if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') p.set(k, obj[k]); });
    return p.toString();
  }
  function normPlace(p) {
    return {
      name: p.name || (p.display_name || '').split(',')[0],
      address: p.display_name,
      lat: +p.lat, lon: +p.lon,
      type: p.type, category: p.category || p.class, osm_id: p.osm_type && (p.osm_type[0].toUpperCase() + p.osm_id),
      bbox: p.boundingbox && p.boundingbox.map(Number), raw: p,
    };
  }
  function geocode(query, opts) {
    opts = opts || {};
    return request('/geocoding/search?' + qs({
      q: query, format: 'jsonv2', addressdetails: 1, limit: opts.limit || 8,
      countrycodes: opts.countrycodes !== undefined ? opts.countrycodes : cfg.countrycodes,
      'accept-language': opts.language || cfg.language,
      viewbox: opts.viewbox && opts.viewbox.join(','), bounded: opts.bounded ? 1 : undefined,
    }), { signal: opts.signal }).then(function (list) { return (list || []).map(normPlace); });
  }
  function reverse(lat, lon, opts) {
    opts = opts || {};
    return request('/geocoding/reverse?' + qs({
      lat: lat, lon: lon, format: 'jsonv2', addressdetails: 1, zoom: opts.zoom || 18,
      'accept-language': opts.language || cfg.language,
    }), { signal: opts.signal }).then(function (p) { return p && !p.error ? normPlace(p) : null; });
  }

  // ---------- Routing ----------
  function decodePolyline6(str) {
    var idx = 0, lat = 0, lon = 0, out = [];
    while (idx < str.length) {
      var b, shift = 0, result = 0;
      do { b = str.charCodeAt(idx++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      lat += (result & 1) ? ~(result >> 1) : (result >> 1);
      shift = 0; result = 0;
      do { b = str.charCodeAt(idx++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      lon += (result & 1) ? ~(result >> 1) : (result >> 1);
      out.push([lon / 1e6, lat / 1e6]);
    }
    return out;
  }

  var VEHICLES = {
    car: 'auto', auto: 'auto', motorbike: 'motor_scooter', motor_scooter: 'motor_scooter',
    truck: 'truck', bus: 'bus', bicycle: 'bicycle', pedestrian: 'pedestrian', walk: 'pedestrian',
  };
  function costingOptions(costing, opts) {
    var o = {};
    if (opts.avoidTolls) o.use_tolls = 0;
    if (opts.avoidHighways) o.use_highways = 0;
    if (costing === 'motor_scooter') { o.use_highways = 0; o.top_speed = 60; }
    if (costing === 'truck' && opts.truck) {
      var t = opts.truck;
      ['height', 'width', 'length', 'weight', 'axle_load'].forEach(function (k) { if (t[k] != null) o[k] = +t[k]; });
      if (t.hazmat) o.hazmat = true;
    }
    var res = {}; res[costing] = o; return res;
  }

  function toLoc(p) {
    if (Array.isArray(p)) return { lon: +p[0], lat: +p[1] };
    return { lat: +p.lat, lon: +(p.lon != null ? p.lon : p.lng) };
  }

  /** route([from, to, ...], { vehicle: 'car'|'motorbike'|'truck'|..., alternatives, avoidTolls, truck:{height,weight,...} }) */
  function route(points, opts) {
    opts = opts || {};
    if (!points || points.length < 2) return Promise.reject(new Error('route: cần ít nhất 2 điểm'));
    var costing = VEHICLES[opts.vehicle || 'car'] || opts.vehicle;
    var body = {
      locations: points.map(toLoc), costing: costing, costing_options: costingOptions(costing, opts),
      units: 'kilometers', language: opts.language === 'en' ? 'en-US' : 'vi-VN', directions_type: 'instructions',
    };
    if (opts.alternatives) body.alternates = typeof opts.alternatives === 'number' ? opts.alternatives : 2;
    var run = function (b) { return request('/routing/route', { method: 'POST', body: b, signal: opts.signal }); };
    return run(body).catch(function (e) {
      if (e.status === 400 && body.language !== 'en-US') { body.language = 'en-US'; return run(body); }
      throw e;
    }).then(function (res) {
      var trips = [res.trip].concat((res.alternates || []).map(function (a) { return a.trip; }));
      return trips.map(function (trip) {
        var coords = [], steps = [];
        trip.legs.forEach(function (leg) {
          var pts = decodePolyline6(leg.shape);
          coords = coords.concat(coords.length ? pts.slice(1) : pts);
          (leg.maneuvers || []).forEach(function (m) {
            steps.push({ instruction: m.instruction, distance_km: m.length, time_s: m.time, street: (m.street_names || [])[0] });
          });
        });
        return {
          distance_km: trip.summary.length, duration_s: trip.summary.time,
          geometry: { type: 'LineString', coordinates: coords }, steps: steps, raw: trip,
        };
      });
    });
  }

  var drawn = 0;
  /** Vẽ tuyến lên map; trả về hàm xoá. */
  function drawRoute(map, r, style) {
    style = style || {};
    var id = 'ms-route-' + (++drawn);
    map.addSource(id, { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: r.geometry } });
    map.addLayer({ id: id + '-casing', type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': style.casing || '#ffffff', 'line-width': (style.width || 6) + 3 } });
    map.addLayer({ id: id, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': style.color || '#2563eb', 'line-width': style.width || 6 } });
    if (style.fit !== false) {
      var c = r.geometry.coordinates, b = [c[0][0], c[0][1], c[0][0], c[0][1]];
      c.forEach(function (p) { b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]); });
      map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: style.padding || 60 });
    }
    return function remove() {
      [id, id + '-casing'].forEach(function (l) { if (map.getLayer(l)) map.removeLayer(l); });
      if (map.getSource(id)) map.removeSource(id);
    };
  }

  function formatDuration(s) {
    var h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
    return h ? h + ' giờ ' + m + ' phút' : m + ' phút';
  }

  var api = {
    version: '1.0.0', init: init, createMap: createMap, loadMapLibre: loadMapLibre, styleUrl: function (s) { need(); return styleUrl(s); },
    tileUrl: function () { need(); return withKey(cfg.gateway + '/tiles/data/openmaptiles/{z}/{x}/{y}.pbf'); },
    geocode: geocode, reverse: reverse, route: route, drawRoute: drawRoute,
    decodePolyline6: decodePolyline6, formatDuration: formatDuration, request: request,
    get config() { return { gateway: cfg.gateway, apiKey: cfg.apiKey ? cfg.apiKey.slice(0, 7) + '…' : null }; },
  };
  global.MapServices = api;
})(typeof window !== 'undefined' ? window : this);
