/* ============================================================================
 *  Brave New World — heads-up display
 *  Region readout, compass ribbon, world map, vehicle instruments, prompts.
 * ==========================================================================*/
(function (global) {
  'use strict';

  var BNW = global.BNW = global.BNW || {};
  var W = BNW.World;

  var el = {};
  var mapImage = null;         // pre-rendered biome map of the whole world
  var MAP_PX = 320;
  var zoomLevels = [3000, 1400, 500];
  var zoomIndex = 0;

  function q(id) { return document.getElementById(id); }

  function init() {
    el.regionName = q('regionName');
    el.regionSub = q('regionSub');
    el.regionCoords = q('regionCoords');
    el.compass = q('compass');
    el.minimap = q('minimap');
    el.mmScale = q('mmScale');
    el.instruments = q('instruments');
    el.insTitle = q('insTitle');
    el.insRows = q('insRows');
    el.prompt = q('prompt');
    el.toast = q('toast');
    el.help = q('help');
    el.helpBody = q('helpBody');
    el.vSpeed = q('vSpeed');
    el.vAlt = q('vAlt');
    el.vTime = q('vTime');
    el.flash = q('flash');
    el.ctx = el.minimap.getContext('2d');

    // compass ribbon: 720° of ticks so it can scroll freely
    var html = '';
    for (var pass = 0; pass < 3; pass++) {
      for (var d = 0; d < 360; d += 15) {
        var label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[d];
        html += '<span class="ctick' + (label ? ' card' : '') + '">' + (label || d) + '</span>';
      }
    }
    el.compass.innerHTML = html;
  }

  /** render the whole continent to an offscreen canvas once */
  function buildMapImage(onProgress, done) {
    var c = document.createElement('canvas');
    c.width = MAP_PX; c.height = MAP_PX;
    var g = c.getContext('2d');
    var img = g.createImageData(MAP_PX, MAP_PX);
    var col = new THREE.Color();
    var y = 0;
    function row() {
      var end = Math.min(MAP_PX, y + 16);
      for (; y < end; y++) {
        for (var x = 0; x < MAP_PX; x++) {
          var wx = (x / MAP_PX - 0.5) * W.SIZE;
          var wz = (y / MAP_PX - 0.5) * W.SIZE;
          var h = W.heightAt(wx, wz);
          W.colorAt(wx, wz, h, col);
          // add a little relief shading
          var hx = W.heightAt(wx + 26, wz) - h;
          var sh = THREE.MathUtils.clamp(1 - hx * 0.012, 0.65, 1.35);
          if (h < W.SEA_LEVEL) sh = 1;
          var i = (y * MAP_PX + x) * 4;
          img.data[i] = Math.min(255, col.r * 255 * sh);
          img.data[i + 1] = Math.min(255, col.g * 255 * sh);
          img.data[i + 2] = Math.min(255, col.b * 255 * sh);
          img.data[i + 3] = 255;
        }
      }
      if (y < MAP_PX) { onProgress(y / MAP_PX); setTimeout(row, 0); }
      else { g.putImageData(img, 0, 0); mapImage = c; done(); }
    }
    row();
  }

  function drawMap(player, game) {
    if (!mapImage) return;
    var ctx = el.ctx;
    var size = el.minimap.width;
    var span = zoomLevels[zoomIndex];
    var p = game.playerWorldPos;

    ctx.save();
    ctx.clearRect(0, 0, size, size);
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 1, 0, 6.283);
    ctx.clip();

    // source rectangle in map-image pixels
    var pxPerM = MAP_PX / W.SIZE;
    var sw = span * pxPerM;
    var sx = (p.x + W.HALF) * pxPerM - sw / 2;
    var sy = (p.z + W.HALF) * pxPerM - sw / 2;
    ctx.imageSmoothingEnabled = span < 2000;
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(mapImage, sx, sy, sw, sw, 0, 0, size, size);

    function toScreen(wx, wz) {
      return [
        (wx - p.x) / span * size + size / 2,
        (wz - p.z) / span * size + size / 2
      ];
    }

    // railway
    var R = BNW.Railway;
    if (R && R.samples.length) {
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (var i = 0; i < R.samples.length; i += 4) {
        var s = toScreen(R.samples[i].p.x, R.samples[i].p.z);
        if (i === 0) ctx.moveTo(s[0], s[1]); else ctx.lineTo(s[0], s[1]);
      }
      ctx.closePath();
      ctx.stroke();
    }

    // named places
    ctx.font = '9px ui-sans-serif, sans-serif';
    ctx.textAlign = 'center';
    for (var key in W.PLACES) {
      var pl = W.PLACES[key];
      var sp = toScreen(pl.x, pl.z);
      if (sp[0] < -20 || sp[0] > size + 20) continue;
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillRect(sp[0] - 1.5, sp[1] - 1.5, 3, 3);
    }

    // vehicles
    var marks = game.mapMarkers();
    marks.forEach(function (mk) {
      var sp2 = toScreen(mk.x, mk.z);
      ctx.fillStyle = mk.color;
      ctx.beginPath();
      ctx.arc(sp2[0], sp2[1], mk.r || 3, 0, 6.283);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 1;
      ctx.stroke();
    });

    // player arrow
    ctx.translate(size / 2, size / 2);
    ctx.rotate(-game.playerHeading + Math.PI);
    ctx.fillStyle = '#ffd479';
    ctx.beginPath();
    ctx.moveTo(0, -6); ctx.lineTo(4.5, 5); ctx.lineTo(0, 2.5); ctx.lineTo(-4.5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // frame
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 1, 0, 6.283);
    ctx.stroke();

    el.mmScale.textContent = span >= 1000 ? (span / 1000).toFixed(1) + ' km' : span + ' m';
  }

  function cycleZoom() {
    zoomIndex = (zoomIndex + 1) % zoomLevels.length;
  }

  var lastRegion = '';
  function update(game, player, dt) {
    var p = game.playerWorldPos;

    // region
    var info = W.regionInfo(p.x, p.z);
    if (info.name !== lastRegion) {
      lastRegion = info.name;
      el.regionName.textContent = info.name;
      el.regionSub.textContent = info.sub;
    }
    el.regionCoords.textContent =
      'X ' + Math.round(p.x) + '   Z ' + Math.round(p.z) + '   ELEV ' + Math.round(p.y) + ' m';

    // compass
    // ribbon: 24 ticks of 40 px per revolution, three revolutions laid out.
    // Centre the tick for the current heading under the marker at x = 210.
    var deg = ((game.playerHeading * 180 / Math.PI) % 360 + 360) % 360;
    var offset = 210 - (24 * 40 + 20 + deg * (40 / 15));
    el.compass.style.transform = 'translateX(' + offset + 'px)';

    // vitals
    el.vSpeed.textContent = Math.round(player.speedKmh());
    el.vAlt.textContent = Math.round(p.y);
    var t = W.getTimeOfDay();
    var hh = Math.floor(t * 24), mm = Math.floor((t * 24 - hh) * 60);
    el.vTime.textContent = (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;

    drawMap(player, game);
  }

  function setInstruments(title, rows) {
    if (!rows) { el.instruments.style.display = 'none'; return; }
    el.instruments.style.display = 'block';
    el.insTitle.textContent = title;
    var html = '';
    for (var i = 0; i < rows.length; i++) {
      html += '<div class="i-row"><span>' + rows[i][0] + '</span><b>' + rows[i][1] + '</b></div>';
    }
    el.insRows.innerHTML = html;
  }

  function setPrompt(text) {
    if (!text) { el.prompt.style.display = 'none'; return; }
    el.prompt.style.display = 'block';
    el.prompt.innerHTML = text;
  }

  var toastTimer = 0;
  function toast(text, seconds) {
    el.toast.style.display = 'block';
    el.toast.innerHTML = text;
    toastTimer = seconds || 3.5;
  }
  function tickToast(dt) {
    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) el.toast.style.display = 'none';
    }
  }

  function setHelp(lines) {
    el.helpBody.innerHTML = lines.join('<br>');
  }

  function toggleHelp() {
    el.help.style.display = el.help.style.display === 'none' ? 'block' : 'none';
  }

  function flash() {
    el.flash.style.opacity = 0.75;
    setTimeout(function () { el.flash.style.opacity = 0; }, 60);
  }

  BNW.HUD = {
    init: init, update: update, buildMapImage: buildMapImage,
    setInstruments: setInstruments, setPrompt: setPrompt,
    toast: toast, tickToast: tickToast, setHelp: setHelp,
    toggleHelp: toggleHelp, flash: flash, cycleZoom: cycleZoom
  };
})(window);
