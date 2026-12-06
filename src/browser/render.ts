import { cssLength, fitSize, intersect, positioned, projectRegions } from '../core/geometry.ts';
import type { Analysis, Rect } from '../core/protection.ts';

const svgNs = 'http://www.w3.org/2000/svg';
const mark = { image: 'data-pureview-image', background: 'data-pureview-bg' };
export type Surface = keyof typeof mark;
export type Paint = 'pending' | 'clear' | 'blocked' | 'masked';

export function paint(element: HTMLElement, surface: Surface, state: Paint | undefined) {
  if (state) element.setAttribute(mark[surface], state);
  else element.removeAttribute(mark[surface]);
}

const length = (value: string) => parseFloat(value) || 0;

function boxes(element: HTMLElement, style: CSSStyleDeclaration) {
  const x = length(style.borderLeftWidth);
  const y = length(style.borderTopWidth);
  const bw = x + length(style.borderRightWidth);
  const bh = y + length(style.borderBottomWidth);
  const px = length(style.paddingLeft);
  const py = length(style.paddingTop);
  const pw = px + length(style.paddingRight);
  const ph = py + length(style.paddingBottom);
  const border = {
    x: 0, y: 0,
    width: (parseFloat(style.width) + (style.boxSizing === 'border-box' ? 0 : bw + pw)) || element.offsetWidth,
    height: (parseFloat(style.height) + (style.boxSizing === 'border-box' ? 0 : bh + ph)) || element.offsetHeight,
  };
  return {
    'border-box': border,
    'padding-box': { x, y, width: border.width - bw, height: border.height - bh },
    'content-box': { x: x + px, y: y + py, width: border.width - bw - pw, height: border.height - bh - ph },
  };
}

export function imageRegions(element: HTMLImageElement, regions: Rect[], padding: number, full: boolean) {
  const style = getComputedStyle(element);
  const areas = boxes(element, style);
  const content = areas['content-box'];
  const position = positioned(content, fitSize(element.naturalWidth, element.naturalHeight, content, style.objectFit), style.objectPosition);
  if (!position || content.width <= 0 || content.height <= 0) return;
  const clip = intersect(position, content);
  const rects = clip ? full ? [clip] : projectRegions(regions, position, clip, padding, devicePixelRatio) : [];
  return { rects, border: areas['border-box'], existingFilter: style.filter };
}

export class ImageMasks {
  private host?: SVGSVGElement;
  private readonly filters = new Map<HTMLElement, SVGFilterElement>();
  private lastId = 0;
  private readonly namespace = `pureview-${crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)}`;

  render(image: HTMLImageElement, regions: Rect[], padding: number, full: boolean): boolean {
    paint(image, 'image', 'pending');
    const layout = imageRegions(image, regions, padding, full);
    if (!layout || (layout.existingFilter !== 'none' && layout.existingFilter !== '')) {
      // Spatial page filters can move or duplicate pixels outside a model box.
      paint(image, 'image', 'blocked');
      this.remove(image);
      return true;
    }
    const { rects, border } = layout;
    if (!rects.length) {
      this.remove(image);
      paint(image, 'image', 'clear');
      return false;
    }
    if (!this.host?.isConnected) {
      this.host ??= document.createElementNS(svgNs, 'svg');
      this.host.setAttribute('width', '0');
      this.host.setAttribute('height', '0');
      this.host.setAttribute('aria-hidden', 'true');
      this.host.style.cssText = 'position:absolute!important;overflow:hidden!important;pointer-events:none!important';
      document.documentElement.append(this.host);
    }
    let filter = this.filters.get(image);
    if (!filter) {
      filter = document.createElementNS(svgNs, 'filter');
      filter.id = `${this.namespace}-${++this.lastId}`;
      filter.setAttribute('filterUnits', 'objectBoundingBox');
      filter.setAttribute('primitiveUnits', 'objectBoundingBox');
      for (const [key, value] of Object.entries({ x: 0, y: 0, width: 1, height: 1 })) filter.setAttribute(key, `${value}`);
      this.host.append(filter);
      this.filters.set(image, filter);
    }
    const merge = document.createElementNS(svgNs, 'feMerge');
    const original = document.createElementNS(svgNs, 'feMergeNode');
    original.setAttribute('in', 'SourceGraphic');
    merge.append(original);
    const floods = rects.map((rect, index) => {
      const flood = document.createElementNS(svgNs, 'feFlood');
      flood.style.setProperty('flood-color', '#000', 'important');
      flood.style.setProperty('flood-opacity', '1', 'important');
      for (const [key, value] of Object.entries({
        x: rect.x / border.width, y: rect.y / border.height, width: rect.width / border.width,
        height: rect.height / border.height, result: `box${index}`,
      })) flood.setAttribute(key, String(value));
      const layer = document.createElementNS(svgNs, 'feMergeNode');
      layer.setAttribute('in', `box${index}`);
      merge.append(layer);
      return flood;
    });
    filter.replaceChildren(...floods, merge);
    const reference = new URL(document.URL);
    reference.hash = filter.id;
    image.style.setProperty('--pureview-filter', `url("${reference.href.replaceAll('"', '%22')}")`, 'important');
    paint(image, 'image', 'masked');
    return true;
  }

  remove(element: HTMLElement) {
    this.filters.get(element)?.remove();
    this.filters.delete(element);
    element.style.removeProperty('--pureview-filter');
  }
}

export type BackgroundInfo = {
  source: string; image: string; position: string; size: string;
  origin: string; clip: string; repeat: string; attachment: string; blend: string;
};

export function readBackground(element: HTMLElement): BackgroundInfo | undefined {
  const previous = element.getAttribute(mark.background);
  if (previous) paint(element, 'background', undefined);
  const style = getComputedStyle(element);
  const image = style.backgroundImage;
  const url = /^url\("((?:[^"\\]|\\.)*)"\)$/.exec(image);
  const candidate = /(?:\burl\(|(?:-webkit-)?image-set\(|\bcross-fade\(|\bpaint\(|\belement\(|\bimage\()/i.test(image);
  const info = candidate ? {
    source: url ? url[1].replace(/\\(["\\])/g, '$1') : '', image, position: style.backgroundPosition,
    size: style.backgroundSize, origin: style.backgroundOrigin, clip: style.backgroundClip,
    repeat: style.backgroundRepeat, attachment: style.backgroundAttachment, blend: style.backgroundBlendMode,
  } : undefined;
  if (previous) paint(element, 'background', previous as Paint);
  return info;
}

function backgroundBox(element: HTMLElement, info: BackgroundInfo, analysis: Analysis): { drawn: Rect; clip: Rect } | undefined {
  if (info.repeat !== 'no-repeat' || info.attachment !== 'scroll' || info.clip === 'text') return;
  const areas = boxes(element, getComputedStyle(element));
  const origin = areas[info.origin as keyof typeof areas];
  const clip = areas[info.clip as keyof typeof areas];
  if (!origin || !clip) return;
  const { width, height } = analysis;
  let size: [number, number];
  if (info.size === 'cover' || info.size === 'contain') size = fitSize(width, height, origin, info.size);
  else {
    const [sx, sy = 'auto'] = info.size.match(/calc\([^)]*\)|[^\s]+/g) ?? [];
    const w = sx === 'auto' ? undefined : cssLength(sx ?? '', origin.width);
    const h = sy === 'auto' ? undefined : cssLength(sy, origin.height);
    if ((sx !== 'auto' && w === undefined) || (sy !== 'auto' && h === undefined)) return;
    size = [w ?? (h === undefined ? width : h * width / height), h ?? (w === undefined ? height : w * height / width)];
  }
  const drawn = positioned(origin, size, info.position);
  if (drawn) return { drawn, clip };
}

export function renderBackground(element: HTMLElement, info: BackgroundInfo, analysis: Analysis, regions: Rect[], padding: number, full: boolean): boolean {
  const layout = backgroundBox(element, info, analysis);
  if (!layout) { paint(element, 'background', 'blocked'); return true; }
  const { drawn, clip } = layout;
  const clipped = intersect(drawn, clip);
  const rects = full ? clipped ? [clipped] : [] : projectRegions(regions, drawn, clip, padding, devicePixelRatio);
  if (!rects.length) { paint(element, 'background', 'clear'); return false; }
  const layered = (map: (rect: Rect) => string, original: string) => [...rects.map(map), original].join(', ');
  const style = element.style;
  style.setProperty('--pureview-bg-image', layered(() => 'linear-gradient(#000, #000)', info.image), 'important');
  style.setProperty('--pureview-bg-position', layered(({ x, y }) => `${x}px ${y}px`, info.position), 'important');
  style.setProperty('--pureview-bg-size', layered(({ width, height }) => `${width}px ${height}px`, info.size), 'important');
  style.setProperty('--pureview-bg-origin', layered(() => 'border-box', info.origin), 'important');
  style.setProperty('--pureview-bg-clip', layered(() => info.clip, info.clip), 'important');
  style.setProperty('--pureview-bg-repeat', layered(() => 'no-repeat', info.repeat), 'important');
  style.setProperty('--pureview-bg-attachment', layered(() => 'scroll', info.attachment), 'important');
  style.setProperty('--pureview-bg-blend', layered(() => 'normal', info.blend), 'important');
  paint(element, 'background', 'masked');
  return true;
}

export function clearBackground(element: HTMLElement) {
  for (const key of ['image', 'position', 'size', 'origin', 'clip', 'repeat', 'attachment', 'blend']) {
    element.style.removeProperty(`--pureview-bg-${key}`);
  }
  paint(element, 'background', undefined);
}
