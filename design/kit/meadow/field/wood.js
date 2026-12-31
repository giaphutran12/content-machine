import { BufferAttribute, BufferGeometry, FrontSide, MathUtils, Mesh, ShaderMaterial, Vector3 } from "three";
import { scene } from "../clay.js";
import { AIR, LAMPS, air, hex } from "./air.js";
import { Floats, SWAY } from "./foliage.js";
import { breeze } from "./grass.js";
import { NOISE, WAKE, wave } from "./wave.js";

const TAU = Math.PI * 2;
const bend = new Vector3();
const away = new Vector3();

/** Trunks, limbs and twigs of everything in the field, in one mesh. */
export class Wood {
                     position = new Floats();
                     normal = new Floats();
                     foot = new Floats();
                     stem = new Floats(); // from the heart of the limb to its bark, and when the growth gets here (0 to 1)
                     bark = new Floats(); // round (cos and sin, wider on thick wood), along, shade
                     index = [];
             root = new Vector3();
    /** The crown this wood carries. Wood darkens as it goes in among the leaves. */
    leaves = [];
    /** Bark: 0 dark brown, 1 warm grey, 2 the reddish bark of conifers, 3 birch. */
    kind = 0;

    /** 1 in the open, 0 well inside the crown. */
    bare(p) {
        let least = 9;
        for (const m of this.leaves) { const x = (p.x - m.x) / m.r, y = (p.y - m.y) / m.h, z = (p.z - m.z) / m.r; least = Math.min(least, x * x + y * y + z * z); }
        return MathUtils.smoothstep(Math.sqrt(least), 0.86, 1.30);
    }

    /** A tapering tube along `line`. `flare` spreads its foot into roots. Near `joint` it is shaded as part of the trunk it leaves, so no seam shows. */
    tube(line, radius, sides, from, to, shade, flare, dice, joint = null) {
        const first = this.position.length / 3, along = new Vector3(), side = new Vector3(1, 0, 0), over = new Vector3(), lobe = dice.range(0, TAU), grain = dice.range(0, 40);
        let run = grain;
        const wide = Math.max(0.55, radius[0] * 6.5);
        for (let i = 0; i < line.length; i++) {
            along.copy(line[Math.min(line.length - 1, i + 1)]).sub(line[Math.max(0, i - 1)]).normalize();
            side.addScaledVector(along, -side.dot(along)).normalize();
            over.crossVectors(along, side);
            if (i > 0) { run += line[i].distanceTo(line[i - 1]); }
            const t = i / (line.length - 1), high = Math.max(0, line[i].y);
            const taper = (radius[Math.max(0, i - 1)] - radius[Math.min(line.length - 1, i + 1)]) / Math.max(0.05, line[Math.max(0, i - 1)].distanceTo(line[Math.min(line.length - 1, i + 1)]));
            const melt = joint === null ? 0 : 0.9 * (1 - MathUtils.smoothstep(run - grain, wide * 0.10, wide * 0.75));
            for (let k = 0; k <= sides; k++) {
                const a = k / sides * TAU, root = flare * Math.exp(-high / 0.42), ridge = Math.cos(a * 5 + lobe) * 0.6 + Math.cos(a * 3 - lobe) * 0.4;
                const r = radius[i] * (1 + root * (0.62 + 0.55 * ridge) + flare * 0.055 * ridge), c = Math.cos(a), s = Math.sin(a);
                const x = side.x * c + over.x * s, y = side.y * c + over.y * s, z = side.z * c + over.z * s;
                this.position.put3(line[i].x + x * r, line[i].y + y * r, line[i].z + z * r);
                const lift = MathUtils.clamp(taper + root * 0.9, -0.6, 1.2), l = Math.hypot(1, lift);
                bend.set((x + along.x * lift) / l, (y + along.y * lift) / l, (z + along.z * lift) / l);
                if (joint !== null && melt > 0) {
                    away.set(line[i].x + x * r - joint.x, 0, line[i].z + z * r - joint.z).normalize();
                    bend.lerp(away, melt).normalize();
                }
                this.normal.put3(bend.x, bend.y, bend.z);
                this.foot.put4(this.root.x, this.root.y, this.root.z, this.kind);
                this.stem.put4(x * r, y * r, z * r, from + (to - from) * t);
                this.bark.put4(c * wide, s * wide, run, shade[i]);
                if (i > 0 && k > 0) {
                    const p = first + i * (sides + 1) + k, q = p - sides - 1;
                    this.index.push(q - 1, q, p - 1, p - 1, q, p);
                }
            }
        }
    }

    /** A limb that leaves the trunk at `a`, bends by way of `b` and `c`, and ends at `d`. */
    limb(a, b, c, d, steps, thick, thin, sides, from, to, collar, shade, dice) {
        const line = [], radius = [], dark = [];
        for (let i = -1; i <= steps; i++) {
            // It begins as a point inside the parent, so no cut end ever shows.
            const t = i < 0 ? 0 : i === 0 ? 0.05 : i / steps, u = 1 - t;
            const p = new Vector3().addScaledVector(a, u * u * u).addScaledVector(b, 3 * u * u * t).addScaledVector(c, 3 * u * t * t).addScaledVector(d, t * t * t);
            if (i > 0 && i < steps) { p.x += dice.range(-0.5, 0.5) * thick; p.y += dice.range(-0.4, 0.4) * thick; p.z += dice.range(-0.5, 0.5) * thick; }
            line.push(p);
            // Wide where it leaves the trunk, so the fork has a collar. The end is a point.
            radius.push(i < 0 || i === steps ? 0.004 : MathUtils.lerp(thick, thin, Math.pow(t, 0.7)) * (1 + collar * Math.exp(-t * 7) * MathUtils.smoothstep(t, 0.03, 0.16)));
            // It darkens into the leaves.
            dark.push(shade * (this.leaves.length > 0 ? this.bare(p) : 1 - MathUtils.smoothstep(t, 0.40, 0.85)));
        }
        this.tube(line, radius, sides, from, to, dark, 0, dice, collar > 0 ? a : null);
    }

    /** Where the next vertex and the next triangle go. A pair of these marks out wood to copy. */
    mark() { return [this.position.length / 3, this.index.length]; }
    /** Copy the wood of `other` between two marks to `root`, in the bark of `kind`: `size` times as large, `tall` times as high for its width, `girth` times as stout. */
    copy(other, from, to, size, tall, girth) {
        const shift = this.position.length / 3 - from[0], up = size * tall, stout = size * girth;
        const p = other.position.data, n = other.normal.data, s = other.stem.data, k = other.bark.data;
        for (let i = from[0]; i < to[0]; i++) {
            const a = i * 3, b = i * 4;
            const x = s[b], y = s[b + 1], z = s[b + 2];
            this.position.put3((p[a] - x) * size + x * stout, (p[a + 1] - y) * up + y * stout, (p[a + 2] - z) * size + z * stout);
            this.normal.put3(n[a], n[a + 1], n[a + 2]);
            this.foot.put4(this.root.x, this.root.y, this.root.z, this.kind);
            this.stem.put4(x * stout, y * stout, z * stout, s[b + 3]);
            this.bark.put4(k[b], k[b + 1], k[b + 2], k[b + 3]);
        }
        for (let i = from[1]; i < to[1]; i++) { this.index.push(other.index[i] + shift); }
    }

    build() {
        const g = new BufferGeometry();
        const set = (key, from, size) => { g.setAttribute(key, new BufferAttribute(from.full(), size)); };
        set("position", this.position, 3); set("normal", this.normal, 3); set("aFoot", this.foot, 4); set("aStem", this.stem, 4); set("aBark", this.bark, 4);
        g.setIndex(this.index);
        const mesh = new Mesh(g, bark);
        mesh.name = "Field wood";
        mesh.frustumCulled = false;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        scene.add(mesh);
        return mesh;
    }
}

const bark = new ShaderMaterial({
    uniforms: { uTime: breeze.uTime, uWave: wave.uWave, uFrom: wave.uFrom, uSun: air.uSun, uSunTint: air.uSunTint, uShade: air.uShade, uHaze: air.uHaze }, lights: true, side: FrontSide,
    vertexShader: `
#include <common>
#include <lights_pars_begin>
#include <shadowmap_pars_vertex>
attribute vec4 aFoot; // foot of the plant, kind of bark
attribute vec4 aStem;
attribute vec4 aBark;
uniform float uTime;
${NOISE}
${WAKE}
${SWAY}
${LAMPS}
varying vec3 vWorld;
varying vec3 vUp;
varying vec4 vBark;
varying vec3 vMagic;
varying vec2 vAge; // seconds since the wave, height
varying float vKind;
void main() {
    float woke = wakeAge(aFoot.xz), front = woke / 0.95 * 1.25 - aStem.w;
    vKind = aFoot.w; vBark = aBark; vAge = vec2(woke, position.y); vUp = normal; vWorld = vec3(0.0); vMagic = vec3(0.0);
    vec4 mvPosition = vec4(0.0); vec3 transformedNormal = vec3(0.0, 1.0, 0.0);
    if (woke <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    // The growing tip is thin and thickens behind it. Ahead of it the tube has no width yet, so nothing shows.
    float thick = smoothstep(0.0, 0.34, front), rise = mix(0.62, 1.0, smoothstep(0.0, 0.8, woke));
    vec3 p = position - aStem.xyz * (1.0 - thick);
    p *= vec3(mix(0.45, 1.0, rise), rise, mix(0.45, 1.0, rise));
    p.xz += leaning(windAt(aFoot.xz), max(0.0, p.y), aFoot.xz);
    vWorld = vec3(aFoot.x, aFoot.y * smoothstep(0.0, 1.5, woke), aFoot.z) + p;
    transformedNormal = normalize((viewMatrix * vec4(normal, 0.0)).xyz);
    mvPosition = viewMatrix * vec4(vWorld, 1.0);
    vMagic = lamplight(mvPosition.xyz, transformedNormal);
    gl_Position = projectionMatrix * mvPosition;
    #include <shadowmap_vertex>
}`,
    fragmentShader: `
#include <common>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${NOISE}
${AIR}
varying vec3 vWorld;
varying vec3 vUp;
varying vec4 vBark;
varying vec3 vMagic;
varying vec2 vAge;
varying float vKind;
void main() {
    float near = 1.0 - smoothstep(12.0, 40.0, distance(cameraPosition, vWorld));
    // Long strokes run up the wood, twisting a little. The pattern is read across the grain, so it closes round the trunk.
    vec2 q = vBark.xy + vec2(vBark.z * 0.17, vBark.z * -0.21) + 20.0; float high = vAge.y;
    float broken = smoothstep(0.30, 0.70, noise2(vec2(vBark.z * 1.1, (q.x + q.y) * 0.9)));
    float ridge = mix(noise2(q * 1.25), noise2(q * 1.55 + 7.0), broken), fine = mix(noise2(q * 4.2 - vBark.z * 0.7), noise2(q * 4.8 + 3.0 + vBark.z * 0.5), broken);
    vec3 up = normalize(vUp);
    float grey = step(0.5, vKind) * step(vKind, 1.5), pine = step(1.5, vKind) * step(vKind, 2.5), birch = step(2.5, vKind);
    vec3 dark = ${hex("#6E5A48")} + grey * vec3(0.040, 0.058, 0.060) + pine * vec3(0.010, -0.026, -0.022) + birch * vec3(0.385, 0.405, 0.375);
    vec3 pale = ${hex("#9E866B")} + grey * vec3(0.070, 0.110, 0.125) + pine * vec3(0.060, -0.045, -0.040) + birch * vec3(0.450, 0.520, 0.530);
    vec3 c = mix(dark, pale, smoothstep(0.22, 0.78, ridge + (fine - 0.5) * 0.34 * near));
    c = mix(c, vec3(0.070, 0.050, 0.044), smoothstep(0.36, 0.20, ridge) * 0.55 * near * (1.0 - birch));
    // Birch peels in short dark dashes that lie across the trunk.
    float dash = noise2(vec2((q.x - q.y) * 1.05, vBark.z * 9.0)) * 0.74 + noise2(vec2((q.x + q.y) * 0.80, vBark.z * 1.7 + 9.0)) * 0.40;
    c = mix(c, vec3(0.075, 0.062, 0.058), birch * smoothstep(0.70, 0.78, dash) * mix(0.55, 0.92, near));
    // Moss climbs a little way up from the roots, and lies along the tops of the limbs.
    float moss = smoothstep(0.62, 0.05, high + (ridge - 0.5) * 1.1) * 0.75 + smoothstep(0.45, 0.95, up.y) * 0.35 * step(1.0, high);
    c = mix(c, vec3(0.150, 0.260, 0.045), clamp(moss, 0.0, 0.8) * (1.0 - birch * 0.6) * (0.55 + 0.45 * fine));
    // Where a limb goes in among the leaves it takes their colour, so it melts into them.
    c = mix(vec3(0.030, 0.120, 0.055), c, smoothstep(0.0, 0.55, vBark.w));
    float light = getShadowMask() * smoothstep(-0.08, 0.70, dot(up, uSun) + (ridge - 0.5) * 0.30 * near) * (0.35 + 0.65 * vBark.w);
    // Shade is not flat: the sky lights it from above and the grass from below.
    float round1 = 0.80 + 0.34 * smoothstep(-0.7, 0.7, up.x * -0.5 + up.y * 0.6 + up.z * 0.3) + (ridge - 0.5) * 0.35;
    c = sunlit(c, light) * mix(mix(vec3(2.05, 1.20, 0.84), vec3(1.55, 1.10, 0.92), birch) * round1, vec3(1.0), light) + c * vMagic * 1.3;
    c += vec3(0.020, 0.034, 0.006) * smoothstep(1.8, 0.0, high) * (1.0 - light);
    c += vec3(0.85, 0.88, 0.32) * exp(-max(0.0, vAge.x) * 3.4) * 0.75;
    gl_FragColor = vec4(inHaze(c, vWorld), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`,
});

/** Trees and bushes add to this as they are planted; `index.ts` builds it once they are done. */
export const wood = new Wood();
