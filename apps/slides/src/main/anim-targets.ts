/**
 * The objects a slide's animations name, as the renderer addresses them: a top-level
 * element by its id, a member of a group by its id and its top-level group's.
 */
import {
  animTargets,
  getSlideAnimations,
  groupMemberRows,
  type AnimTarget,
  type GroupMemberRow,
  type Slide,
  type SlideElement,
} from '@genoffice/pptx-engine'
import type { AnimationItem } from '../shared/ipc'

export interface AnimRef {
  id: string
  /** the top-level group the object is a member of */
  groupId?: string
  name: string
  /** absent for a hidden member: the model leaves it out */
  target?: AnimTarget
}

const flat = (rows: GroupMemberRow[]): GroupMemberRow[] =>
  rows.flatMap((r) => [r, ...flat(r.children ?? [])])

/** Looks an object up by its `<p:cNvPr id>`; undefined when it is not on the slide. */
export function animRefs(
  slide: Slide,
  nameOf: (el: SlideElement) => string,
): (spid: number) => AnimRef | undefined {
  const targets = animTargets(slide)
  // a hidden member is held in its group's bytes only; its effects stay in the list so
  // that writing the list back keeps them
  const held = (spid: number): AnimRef | undefined => {
    for (const top of slide.elements) {
      if (top.type !== 'group') continue
      const row = flat(groupMemberRows(top.anchor.originalXml)).find((r) => r.nvId === String(spid))
      if (row) return { id: `nv:${row.nvId}`, groupId: top.id, name: row.name }
    }
    return undefined
  }
  return (spid) => {
    const target = targets.get(spid)
    if (!target) return held(spid)
    const top = target.groups[0]
    return {
      id: target.el.id,
      ...(top ? { groupId: top.id } : {}),
      name: nameOf(target.el),
      target,
    }
  }
}

/**
 * The slide's animations as the renderer holds them. It sends the whole list back on any edit,
 * so every field an effect has goes along: whatever is left out here is lost from the file.
 */
export function animationItems(
  slide: Slide,
  nameOf: (el?: SlideElement) => string,
): AnimationItem[] {
  const refOf = animRefs(slide, nameOf)
  return getSlideAnimations(slide).flatMap((a): AnimationItem[] => {
    const ref = refOf(a.spid)
    if (!ref) return [] // Leftover animations whose target shape was deleted are not echoed back
    const by = a.triggerSpid != null ? refOf(a.triggerSpid) : undefined
    // nothing can start an effect whose trigger shape is gone
    if (a.triggerSpid != null && !by) return []
    return [
      {
        sourceId: ref.id,
        ...(ref.groupId ? { groupId: ref.groupId } : {}),
        targetName: ref.name || nameOf(),
        effect: a.effect,
        trigger: a.trigger,
        durationMs: a.durationMs,
        delayMs: a.delayMs,
        // a modelled directional effect carries its own direction; a top wipe must not
        // come back to the player as a bare 'wipe' and play bottom-up
        ...(a.direction != null ? { direction: a.direction } : {}),
        ...(a.variant ? { variant: a.variant } : {}),
        ...(a.motionPath != null ? { motionPath: a.motionPath } : {}),
        ...(a.pathPreset != null ? { pathPreset: a.pathPreset } : {}),
        ...(a.pathLocked ? { pathLocked: true } : {}),
        ...(a.paragraph != null ? { paragraph: a.paragraph } : {}),
        ...(a.presetXml != null ? { presetXml: a.presetXml } : {}),
        ...(by
          ? {
              triggerId: by.id,
              ...(by.groupId ? { triggerGroupId: by.groupId } : {}),
              triggerName: by.name || nameOf(),
            }
          : {}),
      },
    ]
  })
}
