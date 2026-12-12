<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { SceneNoticeQueue, sceneNoticeOffsets, type SceneNotice, type SceneNoticeInput } from './scene-notices'

const props=withDefaults(defineProps<{paused?:boolean;maxVisible?:number}>(),{paused:false,maxVisible:3})
const anchor=ref<HTMLElement|null>(null)
const notices=ref<SceneNotice[]>([])
const heights=ref<Record<number,number>>({})
const sceneSize=ref({width:640,height:360})
const announcements=ref<{id:number;text:string}[]>([])
const queue=new SceneNoticeQueue(entries=>{notices.value=entries})
const offsets=computed(()=>sceneNoticeOffsets(notices.value,heights.value))
const width=computed(()=>Math.max(0,Math.min(360,sceneSize.value.width-32)))
const cards=new Map<number,HTMLElement>()
const cardRefs=new Map<number,(element:unknown)=>void>()
let observer:ResizeObserver|undefined
function measure(element:HTMLElement):void {
  const id=Number(element.dataset.noticeId)
  const height=element.getBoundingClientRect().height
  if(Number.isFinite(id)&&heights.value[id]!==height)heights.value={...heights.value,[id]:height}
}
function setCard(id:number,element:unknown):void {
  const previous=cards.get(id)
  if(previous===element)return
  if(previous)observer?.unobserve(previous)
  if(element instanceof HTMLElement){cards.set(id,element);measure(element);observer?.observe(element)}
  else{cards.delete(id);cardRefs.delete(id);const next={...heights.value};delete next[id];heights.value=next}
}
function cardRef(id:number):(element:unknown)=>void {
  let bind=cardRefs.get(id)
  if(!bind){bind=element=>setCard(id,element);cardRefs.set(id,bind)}
  return bind
}
function show(input:SceneNoticeInput):void {
  const notice=queue.show(input)
  announcements.value=[...announcements.value,{id:notice.id,text:input.announcement??[input.message,input.caption].filter(Boolean).join('. ')}].slice(-3)
}
function clear():void {queue.clear();announcements.value=[]}
watch(()=>props.paused,paused=>queue.setPaused(paused),{immediate:true,flush:'sync'})
watch(()=>[props.maxVisible,sceneSize.value.height] as const,([limit,height])=>queue.setLimit(Math.min(limit,height<360?2:limit)),{immediate:true})
onMounted(()=>{
  const scene=anchor.value?.parentElement
  if(!scene)return
  const size=()=>{const rect=scene.getBoundingClientRect();sceneSize.value={width:rect.width,height:rect.height}}
  size()
  observer=new ResizeObserver(entries=>{for(const entry of entries){if(entry.target===scene)size();else if(entry.target instanceof HTMLElement)measure(entry.target)}})
  observer.observe(scene)
  for(const element of cards.values())observer.observe(element)
})
onBeforeUnmount(()=>{observer?.disconnect();queue.clear()})
defineExpose({show,clear})
</script>
<template>
  <div ref="anchor" class="scene-notice-anchor" :class="{'scene-notices-paused':paused}" data-testid="scene-notices">
    <div v-for="notice in notices" :key="notice.id" :ref="cardRef(notice.id)" class="scene-notice-position" :data-notice-id="notice.id" :style="{width:`${width}px`,transform:`translate(-50%, ${offsets[notice.id]??0}px)`}" aria-hidden="true">
      <q-card class="scene-notice-card q-pa-sm" :class="[`bg-${notice.color}`,`text-${notice.textColor}`,{'scene-notice-leaving':notice.leaving}]" data-testid="scene-notice" :data-notice-phase="notice.leaving?'leaving':'visible'">
        <slot :notice="notice">
          <div class="row no-wrap items-center q-col-gutter-sm">
            <div v-if="notice.icon" class="col-auto"><q-icon :name="notice.icon" size="24px" /></div>
            <div class="col"><div class="text-body2 text-weight-medium scene-notice-text">{{ notice.message }}</div><div v-for="(line,index) in notice.lines" :key="index" class="text-body2 scene-notice-text">{{ line }}</div><div v-if="notice.caption" class="text-caption scene-notice-text">{{ notice.caption }}</div></div>
          </div>
        </slot>
      </q-card>
    </div>
    <div class="scene-notice-announcements" role="log" aria-label="События покупателей" aria-live="polite" aria-relevant="additions" aria-atomic="false"><div v-for="item in announcements" :key="item.id">{{ item.text }}</div></div>
  </div>
</template>
<style scoped>
/* Exception: scene-local notifications need a zero-size anchor and variable-height
   stacking below dialogs. Quasar Notify portals to the viewport instead. */
.scene-notice-anchor{position:absolute;z-index:2;left:50%;top:50%;width:0;height:0;pointer-events:none}
.scene-notice-position{position:absolute;left:0;top:0;transition:transform 220ms ease-out;pointer-events:none}
.scene-notice-card{animation:scene-notice-enter 180ms ease-out both;pointer-events:none}
.scene-notice-leaving{animation:scene-notice-exit 450ms ease-in both}
.scene-notice-text{overflow-wrap:anywhere}
.scene-notices-paused .scene-notice-card{animation-play-state:paused}
/* Exception: the installed Quasar package has no visually-hidden live-region utility. */
.scene-notice-announcements{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
@keyframes scene-notice-enter{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:translateY(0)}}
@keyframes scene-notice-exit{from{opacity:1;transform:translateY(0)}to{opacity:0;transform:translateY(-24px)}}
@media(prefers-reduced-motion:reduce){.scene-notice-position{transition:none}.scene-notice-card{animation-name:scene-notice-fade-in}.scene-notice-leaving{animation-name:scene-notice-fade-out}}
@keyframes scene-notice-fade-in{from{opacity:0}to{opacity:1}}
@keyframes scene-notice-fade-out{from{opacity:1}to{opacity:0}}
</style>
