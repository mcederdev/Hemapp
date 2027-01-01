# Vercel-funktion: läser SJ:s turregister (PDF) och skickar tillbaka varje tur som JSON.
# Registret är ett Gantt-schema: varje rad är en tur, staplarnas färg säger vad det är (tåg, betald rast,
# kvartstid, obetalt …) och läget i sidled säger tiden. Vi läser PDF:ens grafik direkt, inte en bild,
# och kontrollerar varje rad mot registrets egna summor (total tid och turlisttid).
from http.server import BaseHTTPRequestHandler
import io
import json
import re

import pdfplumber

MONTHS = {'januari': 1, 'februari': 2, 'mars': 3, 'april': 4, 'maj': 5, 'juni': 6, 'juli': 7, 'augusti': 8,
          'september': 9, 'oktober': 10, 'november': 11, 'december': 12,
          'january': 1, 'february': 2, 'march': 3, 'may': 5, 'june': 6, 'july': 7, 'august': 8, 'october': 10}

# Fyllnadsfärg (avrundad) → typ, enligt teckenförklaringen överst i registret
TYPES = {
    (0.58, 0.95, 0.95): 'betald_rast', (0.2, 0.65, 0.61): 'kvartstid', (0.79, 0.79, 0.79): 'orderlasning',
    (1.0, 0.7, 0.98): 'passresa', (0.0, 0.51, 0.91): 'personalbyte', (0.93, 0.83, 0.09): 'gangtid',
    (0.93, 0.77, 0.08): 'taxi', (0.26, 0.43, 0.11): 'bromsprov', (0.95, 0.93, 0.74): 'disp',
    (0.66, 0.66, 0.66): 'fore_efter_tag', (0.49, 0.49, 0.49): 'dygnsklg', (1.0, 0.59, 0.0): 'vaxling',
    (0.6, 0.41, 0.58): 'medf_vaxling', (0.0, 0.79, 0.33): 'reserv', (0.48, 1.0, 0.7): 'jour',
    (0.29, 0.65, 0.64): 'provkorning', (0.78, 0.0, 0.0): 'utfyllnad',
}
TRAIN = {(0.38, 0.86, 0.35), (0.13, 0.74, 0.91), (0.4, 0.87, 1.0), (0.73, 0.94, 1.0), (1.0, 0.7, 1.0)}
DAY_GREEN = (0.41, 0.67, 0.33)


def col(c):
    if isinstance(c, (tuple, list)):
        return tuple(round(v, 2) for v in c)
    return (round(c, 2),) if c is not None else ()


def size(w, s):
    return round(w['size'], 1) == s


def mins(s):
    h, m = s.split(':')
    return int(h) * 60 + int(m)


def day_tokens(s):
    # "910111213" → [(0,'9'),(1,'10'),…]; dagarna 10–31 är två tecken
    out, j = [], 0
    while j < len(s):
        if s[j] in '123' and j + 1 < len(s) and int(s[j:j + 2]) <= 31:
            out.append((j, s[j:j + 2])); j += 2
        else:
            out.append((j, s[j])); j += 1
    return out


def parse(data):
    pdf = pdfplumber.open(io.BytesIO(data))
    month, station, tours = None, None, []
    for pi, p in enumerate(pdf.pages):
        words = p.extract_words(extra_attrs=['size'])
        text = ' '.join(w['text'] for w in words) if not (month and station) else ''
        if not month:
            m = re.search(r'Period:\s*([A-Za-zåäö]+)\s+(\d{4})', text)
            if m and m.group(1).lower() in MONTHS:
                month = f"{m.group(2)}-{MONTHS[m.group(1).lower()]:02d}"
        if not station:
            m = re.search(r'Åkstation:\s*(\S+)', text)
            if m:
                station = m.group(1)
        # Tidsaxeln: ramen runt schemat går från 00 till 24
        frame = [r for r in p.rects if not r['fill'] and r['x1'] - r['x0'] > 500 and r['bottom'] - r['top'] > 300]
        if not frame:
            continue
        X0, X1 = frame[0]['x0'], frame[0]['x1']
        hw = (X1 - X0) / 24

        def t(x):
            return round((x - X0) / hw * 60)

        names = {}
        for w in words:
            if w['size'] >= 9.5 and w['x0'] < X0 - 50:
                names.setdefault(round(w['top']), []).append(w)
        rows = [(k, ' '.join(x['text'] for x in sorted(ws, key=lambda x: x['x0']))) for k, ws in sorted(names.items())]
        for i, (k, name) in enumerate(rows):
            lo = max(k - 25, (rows[i - 1][0] + k) / 2 if i else k - 25)
            hi = min(k + 25, (rows[i + 1][0] + k) / 2 if i + 1 < len(rows) else k + 25)
            inband = [r for r in p.rects if r['fill'] and lo < r['top'] < hi and X0 - 1 <= r['x0'] < X1]
            bars = [r for r in inband if r['x1'] - r['x0'] < 600 and 13 < r['bottom'] - r['top'] < 15]
            inner = [r for r in inband if 7 < r['bottom'] - r['top'] < 9.5]
            # Giltiga dagar: gröna rutor bakom datumen
            greens = [r for r in p.rects if r['fill'] and lo - 4 < r['top'] < hi and X0 - 50 < r['x0'] < X0 and col(r['non_stroking_color']) == DAY_GREEN]
            dw = [w for w in words if size(w, 4.0) and lo - 6 < w['top'] < hi and X0 - 50 < w['x0'] < X0]
            days = set()
            for g in greens:
                cx, cy = (g['x0'] + g['x1']) / 2, (g['top'] + g['bottom']) / 2
                for w in dw:
                    if w['top'] - 1 < cy < w['bottom'] + 1 and w['x0'] - 1 < cx < w['x1'] + 1:
                        cw = (w['x1'] - w['x0']) / len(w['text'])
                        idx = int((cx - w['x0']) / cw)
                        for j, tk in day_tokens(w['text']):
                            if j <= idx < j + len(tk):
                                days.add(int(tk))
            segs, seen = [], set()
            for q in inner:
                if col(q['non_stroking_color']) in TRAIN and ('t', round(q['x0'], 1)) not in seen:
                    seen.add(('t', round(q['x0'], 1)))
                    segs.append({'type': 'tag', 's': t(q['x0']), 'e': t(q['x1'])})
            for r in bars:
                c, key = col(r['non_stroking_color']), (round(r['x0'], 1), round(r['x1'], 1))
                if key in seen:
                    continue
                if c == (0.0,):
                    ty = 'obetalt'
                elif c == (1.0, 1.0, 1.0):
                    if not r['stroke']:
                        continue  # vit ruta under ett tåg
                    ty = 'ovrigt'
                else:
                    ty = TYPES.get(c)
                if not ty:
                    continue
                seen.add(key)
                segs.append({'type': ty, 's': t(r['x0']), 'e': t(r['x1'])})
            segs.sort(key=lambda s: (s['s'], s['type'] != 'tag'))
            tw = [w for w in words if size(w, 5.0) and lo < w['top'] < hi and re.fullmatch(r'\d{2,6}', w['text']) and w['x0'] > X0]
            sw = [w for w in words if size(w, 3.0) and lo < w['top'] < hi and re.fullmatch(r'[A-ZÅÄÖ][A-ZÅÄÖ.]*[a-zåäö]*', w['text']) and w['x0'] > X0 - 5]
            for s in segs:
                if s['type'] != 'tag':
                    continue
                xs, xe = X0 + s['s'] / 60 * hw, X0 + s['e'] / 60 * hw
                for w in tw:
                    if xs - 1 <= (w['x0'] + w['x1']) / 2 <= xe + 1:
                        s['train'] = w['text']
                fr = [w for w in sw if abs(w['x1'] - xs) < 2 or abs(w['x0'] - xs) < 2]
                to = [w for w in sw if abs(w['x0'] - xe) < 2 or abs(w['x1'] - xe) < 2]
                if fr:
                    s['from'] = min(fr, key=lambda w: abs(w['x1'] - xs))['text']
                if to:
                    s['to'] = min(to, key=lambda w: abs(w['x0'] - xe))['text']
            totals = [w['text'] for w in words if size(w, 7.0) and lo < w['top'] < hi and w['x0'] > X1]
            ok = None
            if segs and len(totals) >= 2 and all(re.fullmatch(r'\d\d:\d\d', x) for x in totals[:2]):
                tot = max(s['e'] for s in segs) - min(s['s'] for s in segs)
                unpaid = sum(s['e'] - s['s'] for s in segs if s['type'] == 'obetalt')
                kv = sum(s['e'] - s['s'] for s in segs if s['type'] == 'kvartstid')
                ok = abs(tot - mins(totals[1])) <= 1 and abs(tot - unpaid - kv * 0.75 - mins(totals[0])) <= 1.5
            nm = re.match(r'^(\S+?),?\s*(?:dag\s*(\d))?$', name)
            tours.append({'name': nm.group(1) if nm else name, 'dag': int(nm.group(2)) if nm and nm.group(2) else 1,
                          'days': sorted(days), 'segments': segs, 'totals': totals[:3], 'ok': ok, 'page': pi + 1})
    return {'month': month, 'station': station, 'tours': tours,
            'checked': sum(1 for x in tours if x['ok']), 'count': len(tours)}


class handler(BaseHTTPRequestHandler):
    def _send(self, code, body):
        out = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('content-type', 'application/json; charset=utf-8')
        self.send_header('content-length', str(len(out)))
        self.end_headers()
        self.wfile.write(out)

    def do_POST(self):
        n = int(self.headers.get('content-length') or 0)
        if not n or n > 4_000_000:
            return self._send(400, {'error': 'Skicka turregistret som PDF (högst 4 MB)'})
        data = self.rfile.read(n)
        if data.startswith(b'\x00MSMAMARPCRYPT'):
            # Jobbtelefonens skydd (Microsoft Intune) har krypterat filen när den sparades ur
            # Outlook/Teams. Den går inte att läsa utanför jobbapparna.
            return self._send(400, {'error': 'Filen är låst av jobbtelefonens skydd (Intune) och går inte att läsa. '
                                             'Hämta turregistret på en dator, eller spara det ur Outlook/Teams som PDF '
                                             'på ett annat sätt, och ladda upp igen.'})
        start = data.find(b'%PDF', 0, 1024)
        if start < 0:
            return self._send(400, {'error': 'Filen är ingen PDF'})
        data = data[start:]
        try:
            res = parse(data)
        except Exception:
            return self._send(422, {'error': 'Kunde inte läsa turregistret'})
        if not res['tours'] or not res['month']:
            return self._send(422, {'error': 'Hittade inga turer i filen. Är det SJ:s turregister?'})
        return self._send(200, res)
