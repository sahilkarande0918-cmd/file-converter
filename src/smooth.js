import Lenis from 'lenis'
import 'lenis/dist/lenis.css'

// Smooth inertial scroll + transform-only parallax (GPU composited, no layout work).
export const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
export const lenis = reduceMotion ? null : new Lenis({ lerp: 0.09, smoothWheel: true })

function onScroll(y) {
  if (reduceMotion) return
  for (const el of document.querySelectorAll('[data-speed]')) {
    el.style.transform = `translate3d(0,${(y * +el.dataset.speed).toFixed(1)}px,0)`
  }
  for (const el of document.querySelectorAll('[data-progress]')) {
    el.style.setProperty('--p', Math.min(1, y / (+el.dataset.progress || 500)).toFixed(3))
  }
}

if (lenis) {
  lenis.on('scroll', (e) => onScroll(e.scroll))
  const raf = (t) => { lenis.raf(t); requestAnimationFrame(raf) }
  requestAnimationFrame(raf)
} else {
  addEventListener('scroll', () => onScroll(scrollY), { passive: true })
}

export function scrollToTarget(target, immediate = false, offset = -16) {
  if (lenis) return lenis.scrollTo(target, { offset, immediate })
  const el = typeof target === 'string' ? document.querySelector(target) : target
  const top = typeof target === 'number' ? target : el?.getBoundingClientRect().top + scrollY + offset
  scrollTo({ top: top || 0, behavior: immediate || reduceMotion ? 'auto' : 'smooth' })
}

// Fade/slide-in for [data-reveal] blocks as they enter the viewport.
const io = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target) }
}, { rootMargin: '0px 0px -8% 0px' })
export function observeReveals() {
  for (const el of document.querySelectorAll('[data-reveal]:not(.in)')) io.observe(el)
  onScroll(lenis ? lenis.scroll : scrollY)
}
