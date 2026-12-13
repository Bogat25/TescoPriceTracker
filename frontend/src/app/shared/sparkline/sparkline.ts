import { Component, input, computed } from '@angular/core';

@Component({
  selector: 'app-sparkline',
  styles: [':host(.history) svg { width:100%; height:auto; }'],
  template: `
    @if (data().length >= 2) {
      <svg
        [attr.width]="width()"
        [attr.height]="height()"
        [attr.viewBox]="'0 0 ' + width() + ' ' + height()"
        style="display:block;flex-shrink:0"
      >
        <defs>
          <linearGradient [attr.id]="gradId" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" [attr.stop-color]="color()" stop-opacity="0.28"/>
            <stop offset="100%" [attr.stop-color]="color()" stop-opacity="0"/>
          </linearGradient>
        </defs>
        <!-- Area fill -->
        <path [attr.d]="areaPath()" [attr.fill]="'url(#' + gradId + ')'"/>
        <!-- Line -->
        <polyline
          [attr.points]="linePoints()"
          fill="none"
          [attr.stroke]="color()"
          stroke-width="1.8"
          stroke-linejoin="round"
          stroke-linecap="round"
        />
        @for (v of data(); track $index) {
          <circle [attr.cx]="xs()[$index]" [attr.cy]="ys()[$index]" [attr.fill]="color()" r="1.55">
            <title>{{v}} Ft</title>
          </circle>
        }
      </svg>
    }
  `,
})
export class Sparkline {
  data   = input.required<number[]>();
  color  = input<string>('#3b9eff');
  width  = input<number>(80);
  height = input<number>(28);

  readonly gradId = `spk${Math.random().toString(36).slice(2, 8)}`;

  xs = computed(()=>this.data().map((_,i)=>2+i*(this.width()-4)/Math.max(1,this.data().length-1)));
  ys = computed(()=>{
    const d=this.data(), min=Math.min(...d), range=Math.max(...d)-min;
    return d.map(v=>range ? this.height()-2-(v-min)/range*(this.height()-4) : this.height()/2);
  });
  linePoints = computed(()=>this.xs().map((x,i)=>[x,this.ys()[i]].join(',')).join(' '));

  areaPath = computed(() => {
    const pts = this.linePoints();
    if (!pts) return '';
    const w = this.width(), h = this.height();
    const pArr = pts.split(' ');
    return `M ${pArr.join(' L ')} L ${w} ${h} L 0 ${h} Z`;
  });
}
