#!/usr/bin/env python3
"""Build the full gallery-style concept of therapywithlaury.com.

The home page is hand-made (index.html). Every other page takes its real
content from the live site, strips the old markup down to plain semantic HTML
and wraps it in the concept's header, footer and stylesheet.

Usage: python3 build.py            (fetches live pages into .cache/ when missing)
Output: site/  (one folder per page, e.g. site/about/index.html)
"""
import html, io, os, re, shutil, sys, urllib.request
from html.parser import HTMLParser
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, '.cache')
OUT = os.path.join(HERE, 'site')
LIVE = 'https://www.therapywithlaury.com'
UA = {'User-Agent': 'Mozilla/5.0 (concept-builder)'}

PAGES = ['about', 'working-with-me', 'blog', 'faq', 'lets-talk', 'sketchbook', 'for-referrers',
         'autism-therapy', 'adhd-therapy', 'audhd-therapy', 'burnout-therapy', 'teen-therapy',
         'expressive-arts-therapy', 'good-faith-estimate', 'privacy', 'terms', 'cookies']
TOPICS = ['burnout', 'depression', 'diagnosis', 'finding-a-therapist', 'masking',
          'neuro-affirming-therapy', 'relationships', 'talk-therapy-cbt']
DOWNLOADS = ['therapy-with-laury-referral-sheet-print.pdf', 'therapy-with-laury-referral-sheet.pdf',
             'unmasking-sketchbook.pdf']


def fetch(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def cached(path):
    os.makedirs(CACHE, exist_ok=True)
    f = os.path.join(CACHE, (path.strip('/') or 'index').replace('/', '__') + '.html')
    if not os.path.exists(f):
        open(f, 'wb').write(fetch(LIVE + path))
    return open(f, encoding='utf-8').read()


def blog_posts():
    s = cached('/blog')
    return sorted(set(re.findall(r'href="/blog/((?!topic/)[a-z0-9-]+)"', s)))


# ---------------------------------------------------------------- images
IMG_DIR = os.path.join(OUT, 'img', 'live')
_img_done = {}


def local_image(srcset, src):
    """Pick the largest candidate, download it once, return the local URL."""
    best, bw = src, 0
    for part in (srcset or '').split(','):
        bits = part.strip().split()
        if len(bits) == 2 and bits[1].endswith('w'):
            w = int(bits[1][:-1])
            if w > bw:
                best, bw = bits[0], w
        elif len(bits) == 2 and bits[1].endswith('x') and not bw:
            best = bits[0]
    if not best or not best.startswith('/_astro/'):
        return None
    stem = best.split('/')[-1].split('.')[0]
    if stem in _img_done:
        return _img_done[stem]
    out = os.path.join(IMG_DIR, stem + '.webp')
    if not os.path.exists(out):
        os.makedirs(IMG_DIR, exist_ok=True)
        raw = fetch(LIVE + best)
        im = Image.open(io.BytesIO(raw))
        im = im.convert('RGBA' if im.mode in ('RGBA', 'LA', 'P') else 'RGB')
        im.thumbnail((1200, 1200))
        im.save(out, 'WEBP', quality=72)
    _img_done[stem] = '/img/live/' + stem + '.webp'
    return _img_done[stem]


# ---------------------------------------------------------------- sanitiser
KEEP_ATTRS = {'href', 'alt', 'open', 'type', 'name', 'id', 'for', 'placeholder', 'required', 'value',
              'rows', 'cols', 'colspan', 'rowspan', 'role', 'aria-label', 'aria-labelledby',
              'aria-describedby', 'aria-hidden', 'autocomplete', 'inputmode', 'checked', 'maxlength',
              'class', 'start', 'datetime', 'title', 'target', 'rel', 'download', 'scope', 'lang'}
SKIP_TAGS = {'script', 'style', 'noscript', 'template', 'svg', 'source', 'iframe'}
VOID = {'br', 'img', 'input', 'hr', 'wbr', 'col', 'meta', 'link', 'source', 'area', 'embed'}
SKIP_CLASSES = {'hp', 'sr-only', 'search', 'ml__alert', 'story__cover', 'jazz__bg', 'top__shade',
                'stage__fade-top', 'stage__fade-bottom'}


def fix_href(h):
    if h.startswith(LIVE):
        h = h[len(LIVE):] or '/'
    if h.startswith('/downloads/'):
        return LIVE + h  # PDFs are served from the live site's public copies
    if h.startswith('/') and not h.startswith('//'):
        path, _, frag = h.partition('#')
        path = path.rstrip('/') or '/'
        return path + ('#' + frag if frag else '')
    return h


class Clean(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.out, self.skip, self.in_main = [], 0, False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'main':
            self.in_main = True
            return
        if not self.in_main:
            return
        classes = set((a.get('class') or '').split())
        if self.skip:
            if tag not in VOID:
                self.skip += 1
            return
        if tag in SKIP_TAGS or 'hidden' in a or classes & SKIP_CLASSES or \
                (tag == 'input' and a.get('type') == 'hidden'):
            if tag not in VOID:
                self.skip = 1
            return
        if tag == 'picture':
            return
        if tag == 'img':
            url = local_image(a.get('srcset'), a.get('src'))
            if not url:
                return
            alt = html.escape(a.get('alt') or '', quote=True)
            cls = (' class="%s"' % ' '.join(sorted(classes))) if classes else ''
            self.out.append(f'<img src="{url}" alt="{alt}"{cls} loading="lazy" decoding="async">')
            return
        keep = []
        for k, v in attrs:
            if k not in KEEP_ATTRS:
                continue
            if k == 'class':
                v = ' '.join(c for c in v.split() if not c.startswith('astro-'))
                if not v:
                    continue
            if k == 'href':
                v = fix_href(v)
            if k == 'target' and v == '_blank':
                keep.append(('rel', 'noopener'))
            keep.append((k, v))
        if tag == 'details' and 'more' in classes:
            keep.append(('open', None))
        if tag == 'form':
            keep.append(('data-concept-form', None))
        if tag == 'a' and (a.get('href') or '').startswith('http') and \
                not (a.get('href') or '').startswith(LIVE):
            keep = [(k, v) for k, v in keep if k not in ('target', 'rel')] + \
                   [('target', '_blank'), ('rel', 'noopener')]
        seen, parts = set(), []
        for k, v in keep:
            if k in seen:
                continue
            seen.add(k)
            parts.append(k if v is None else f'{k}="{html.escape(v, quote=True)}"')
        self.out.append(f'<{tag}' + ''.join(' ' + p for p in parts) + '>')

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)

    def handle_endtag(self, tag):
        if tag == 'main':
            self.in_main = False
            return
        if not self.in_main or tag in VOID or tag == 'picture':
            return
        if self.skip:
            self.skip -= 1
            return
        self.out.append(f'</{tag}>')

    def handle_data(self, d):
        if self.in_main and not self.skip:
            self.out.append(d)

    def handle_entityref(self, n):
        self.handle_data(f'&{n};')

    def handle_charref(self, n):
        self.handle_data(f'&#{n};')


def clean_main(src):
    p = Clean()
    p.feed(src)
    body = ''.join(p.out)
    body = re.sub(r'\n\s*\n+', '\n', body)
    # drop wrappers left empty after removing JavaScript-only controls
    empty = re.compile(r'<(div|section|nav|aside|span|p|ul|ol|li)(\s[^>]*)?>\s*</\1>')
    while empty.search(body):
        body = empty.sub('', body)
    return body


def page_meta(src):
    t = re.search(r'<title>(.*?)</title>', src, re.S)
    d = re.search(r'<meta name="description" content="([^"]*)"', src)
    return (t.group(1).strip() if t else 'Therapy with Laury'), (d.group(1) if d else '')


# ---------------------------------------------------------------- shell
NAV = [('/about', 'About'), ('/working-with-me', 'Working with me'),
       ('/blog', 'Journal'), ('/faq', 'FAQ'), ('/lets-talk', 'Let’s talk')]


def header(current, over_hero=False):
    def li(href, label):
        cur = ' aria-current="page"' if current == href or (href == '/blog' and current.startswith('/blog')) else ''
        return f'<li><a href="{href}"{cur}>{label}</a></li>'
    left = ''.join(li(h, l) for h, l in NAV[:2])
    right = ''.join(li(h, l) for h, l in NAV[2:])
    menu = ''.join(f'<li><a href="{h}">{l}</a></li>' for h, l in [('/', 'Home')] + NAV)
    cls = '' if over_hero else ' class="inner"'
    return f'''<header id="hdr"{cls}>
  <div class="wrap nav">
    <ul>{left}</ul>
    <a href="/" class="mark" aria-label="Therapy with Laury, home"><small>Therapy with</small>Laury</a>
    <ul class="right">{right}<li><button class="ease" id="ease" aria-pressed="false" title="Calmer motion, larger text and higher contrast">Ease</button></li></ul>
    <button class="menu-btn" id="menu-btn" aria-expanded="false" aria-controls="menu">Menu</button>
  </div>
  <nav class="menu" id="menu" aria-label="Site"><ul>{menu}</ul></nav>
</header>'''


FOOTER = '''<footer>
  <div class="wrap foot">
    <div>
      <span class="mark"><small>Therapy with</small>Laury</span>
      <p class="foot-about">Lauren (Laury) Monk of <i>Therapy with Laury</i> is a Registered Associate Marriage and Family Therapist (AMFT #158568). She provides neurodiversity-affirming therapy for ADHD, AuDHD, Autistic, and neurodivergent adults and teens online throughout California. She is employed by the <a href="https://mindfulcenter.org/" target="_blank" rel="noopener">Center for Mindful Psychotherapy</a>, and supervised by licensed therapist Lori Crowley, LMFT #121471, LPCC #10892, of <a href="https://exptherapy.com/" target="_blank" rel="noopener">ExP THERAPY®</a>.</p>
    </div>
    <div><h4>Practice</h4><ul><li><a href="/about">About</a></li><li><a href="/working-with-me">Working with me</a></li><li><a href="/blog">Journal</a></li><li><a href="/faq">FAQ</a></li><li><a href="/sketchbook">Unmasking Sketchbook</a></li><li><a href="/for-referrers">For referrers</a></li></ul></div>
    <div><h4>Focus</h4><ul><li><a href="/autism-therapy">Autism</a></li><li><a href="/adhd-therapy">ADHD</a></li><li><a href="/audhd-therapy">AuDHD</a></li><li><a href="/burnout-therapy">Burnout</a></li><li><a href="/teen-therapy">Teens</a></li><li><a href="/expressive-arts-therapy">Expressive arts</a></li></ul></div>
    <div><h4>Get in touch</h4><ul><li><a href="/lets-talk">Let’s talk</a></li><li><a href="mailto:hello@therapywithlaury.com">hello@therapywithlaury.com</a></li><li><a href="tel:+14084134395">(408) 413-4395</a></li><li class="muted">Mon–Fri, 10am–7pm</li></ul></div>
    <div class="legal">
      <p><strong>Emergency notice:</strong> This website and its contact forms are not monitored 24/7 and cannot be used to handle psychiatric emergencies. If you are experiencing a life-threatening emergency, suicidal thoughts, or need immediate assistance, please call or text <a href="tel:988">988</a> (Suicide &amp; Crisis Lifeline), or go to your nearest emergency room.</p>
      <p>© 2026 Therapy with Laury · <a href="/privacy">Privacy policy</a> · <a href="/terms">Terms of use</a> · <a href="/cookies">Cookie policy</a> · <a href="/good-faith-estimate">Good Faith Estimate</a></p>
    </div>
  </div>
</footer>'''

SCRIPT = '''<script>
  const hdr=document.getElementById('hdr');
  const onScroll=()=>hdr.classList.toggle('solid',hdr.classList.contains('inner')||window.scrollY>(document.querySelector('.hero')?innerHeight*0.85:10));
  addEventListener('scroll',onScroll,{passive:true});onScroll();
  const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}),{threshold:.12});
  document.querySelectorAll('.rv').forEach(el=>io.observe(el));
  const ease=document.getElementById('ease');
  if(localStorage.getItem('ease')==='1'){document.body.classList.add('easy');ease.setAttribute('aria-pressed','true')}
  ease.addEventListener('click',()=>{const on=document.body.classList.toggle('easy');ease.setAttribute('aria-pressed',on);localStorage.setItem('ease',on?'1':'0')});
  const mb=document.getElementById('menu-btn');
  mb.addEventListener('click',()=>{const open=document.body.classList.toggle('menu-open');mb.setAttribute('aria-expanded',open);mb.textContent=open?'Close':'Menu'});
  document.querySelectorAll('form[data-concept-form]').forEach(f=>f.addEventListener('submit',e=>{e.preventDefault();
    let n=f.querySelector('.concept-note');if(!n){n=document.createElement('p');n.className='concept-note';n.setAttribute('role','status');f.appendChild(n)}
    n.textContent='Design concept: this form is not connected, so nothing was sent. On the live site this sends your details to Laury.'}));
</script>'''


def shell(title, desc, current, body, base_css, page_class, over_hero=False):
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>{title}</title>
<meta name="description" content="{desc}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter+Tight:ital,wght@0,300;0,400;0,500;1,300;1,400&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/site.css">
</head>
<body class="{page_class}">
<div class="concept" aria-hidden="true">Design concept · not live</div>
{header(current, over_hero)}
{body}
{FOOTER}
{SCRIPT}
</body>
</html>
'''


# ---------------------------------------------------------------- build
def main():
    if os.path.isdir(OUT):
        for name in os.listdir(OUT):
            if name == 'img':
                continue
            p = os.path.join(OUT, name)
            shutil.rmtree(p) if os.path.isdir(p) else os.remove(p)
    os.makedirs(OUT, exist_ok=True)

    home = open(os.path.join(HERE, 'index.html'), encoding='utf-8').read()
    base_css = re.search(r'<style>(.*?)</style>', home, re.S).group(1)
    inner_css = open(os.path.join(HERE, 'inner.css'), encoding='utf-8').read()
    open(os.path.join(OUT, 'site.css'), 'w').write(base_css + '\n' + inner_css)

    # home: shared header/footer/script, external stylesheet
    hbody = re.search(r'<main>.*?</main>', home, re.S).group(0)
    open(os.path.join(OUT, 'index.html'), 'w').write(
        shell('Laury Monk, AMFT: Autistic &amp; ADHD Therapist, Online in CA',
              'Therapy for neurodivergent (ASD/ADHD) teens and adults, by a therapist who gets it.',
              '/', hbody, base_css, 'home', over_hero=True))
    shutil.copytree(os.path.join(HERE, 'img'), os.path.join(OUT, 'img'), dirs_exist_ok=True)

    paths = ['/' + p for p in PAGES] + ['/blog/' + p for p in blog_posts()] + \
            ['/blog/topic/' + t for t in TOPICS]
    for path in paths:
        src = cached(path)
        title, desc = page_meta(src)
        body = '<main class="page">' + clean_main(src) + '</main>'
        kind = 'post' if path.startswith('/blog/') and '/topic/' not in path else \
               'topic' if '/topic/' in path else path.strip('/').replace('/', '-')
        d = os.path.join(OUT, path.strip('/'))
        os.makedirs(d, exist_ok=True)
        open(os.path.join(d, 'index.html'), 'w').write(
            shell(title + ' · concept', desc, path, body, base_css, 'inner p-' + kind))
        print('built', path)

    open(os.path.join(OUT, 'robots.txt'), 'w').write('User-agent: *\nDisallow: /\n')
    print('pages:', len(paths) + 1)


if __name__ == '__main__':
    main()
