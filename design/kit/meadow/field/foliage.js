import { BufferAttribute, BufferGeometry, Color, DoubleSide, InstancedBufferAttribute, InstancedMesh, NoBlending, NoColorSpace, ShaderMaterial, Vector3 } from "three";
import { assets, scene } from "../clay.js";
import { settings } from "../settings.js";
import { AIR, LAMPS, SUN, air } from "./air.js";
import { breeze } from "./grass.js";
import { NOISE, WAKE, wave, drawn } from "./wave.js";

/**
 * Leaves for the trees and bushes. A crown is a heap of rounded masses, each covered in sprays: flat cards that turn to face
 * the view and carry a painted cluster of small leaves. A spray is lit by the mass it sits on, not by its own card, so
 * light falls over the crown in soft painted volumes while the outline stays ragged and leafy.
 */

/** Numbers that come out the same in every game, so each tree always looks as it did when it was checked. */
export class Dice {
    seed;
    constructor(seed) { this.seed = seed; }
    next() {
        // The remainder by hand: `%` on numbers this large is slow, and this is asked some hundred thousand times.
        const v = this.seed * 16807 + 11, r = v - Math.floor(v / 2147483647) * 2147483647;
        this.seed = r < 0 ? r + 2147483647 : r >= 2147483647 ? r - 2147483647 : r;
        return this.seed / 2147483647;
    }
    range(a, b) { return a + (b - a) * this.next(); }
}

/** A list of numbers for the graphics card that grows as it is filled. Plain arrays cost several times as much here. */
export class Floats {
    data = new Float32Array(1 << 15);
    length = 0;
            room(more) {
        if (this.length + more <= this.data.length) { return; }
        const wide = new Float32Array(this.data.length * 2);
        wide.set(this.data);
        this.data = wide;
    }
    put3(a, b, c) { this.room(3); const d = this.data, n = this.length; d[n] = a; d[n + 1] = b; d[n + 2] = c; this.length = n + 3; }
    put4(a, b, c, e) { this.room(4); const d = this.data, n = this.length; d[n] = a; d[n + 1] = b; d[n + 2] = c; d[n + 3] = e; this.length = n + 4; }
    full() { return this.data.slice(0, this.length); }
}

/** A rounded mass of leaves: middle, half width and half height in metres, all from the foot of the plant. */
                                                                             

/** The wind of the grass, for anything that stands above it. Needs NOISE and uTime. Wood and leaves bend by the same rule. */
export const SWAY = `
vec2 windAt(vec2 at) {
    float gust = smoothstep(0.42, 0.86, noise2(at * 0.085 - vec2(uTime * 0.62, uTime * 0.24)));
    return vec2(0.86, 0.34) * (0.10 + gust * 0.62);
}
/** How far a point \`high\` metres up a plant is carried when the wind at its foot is \`wind\`. */
vec2 leaning(vec2 wind, float high, vec2 foot) {
    return (wind + vec2(sin(uTime * 0.9 + foot.x), cos(uTime * 0.7 + foot.y)) * 0.06) * high * high * 0.0046;
}
`;

const leaves = assets.texture("assets/textures/field/leaves.png");
leaves.colorSpace = NoColorSpace;
leaves.anisotropy = 4;

/** Fewer sprays are drawn bigger, so a thinned crown keeps its body. */
const fuller = { value: 1 };

const paint = new ShaderMaterial({
    uniforms: {
        uTime: breeze.uTime, uWalker: breeze.uWalker, uWave: wave.uWave, uFrom: wave.uFrom, uSun: air.uSun, uSunTint: air.uSunTint, uShade: air.uShade, uHaze: air.uHaze,
        uLeaves: { value: leaves }, uFuller: fuller,
    },
    lights: true, side: DoubleSide, blending: NoBlending, alphaToCoverage: true,
    vertexShader: `
#include <common>
#include <lights_pars_begin>
#include <shadowmap_pars_vertex>
attribute vec4 aFoot; // foot of the plant, and how far toward the sun to look for shadows cast by others
attribute vec4 aMass; // middle of its mass from the foot, and seconds after the wave that it opens
attribute vec4 aSpray; // from the middle of the mass, and size
attribute vec4 aSkin; // way the mass faces here, and how much sun gets through to it
attribute vec4 aPaint; // colour, seed
uniform float uTime;
uniform float uFuller;
uniform vec3 uWalker;
uniform vec3 uSun;
${NOISE}
${WAKE}
${SWAY}
${LAMPS}
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vPaint;
varying vec3 vMagic;
varying vec4 vLight; // sun on the mass, how near its outline, how far off, how newly opened
void main() {
    vUv = vec2(0.0); vWorld = vec3(0.0); vPaint = vec3(0.0); vMagic = vec3(0.0); vLight = vec4(0.0);
    vec4 mvPosition = vec4(0.0); vec3 transformedNormal = vec3(0.0, 1.0, 0.0);
    vec4 gone = vec4(2.0, 2.0, 2.0, 1.0);
    float seed = aPaint.w;
    vec3 mass = aMass.xyz, spray = aSpray.xyz, n = aSkin.xyz;
    float woke = wakeAge(aFoot.xz), age = woke - aMass.w, own = age - 0.05 - fract(seed * 7.31) * 0.24;
    vec3 foot = vec3(aFoot.x, aFoot.y * smoothstep(0.0, 1.5, woke), aFoot.z);
    // The sun's view has a flat projection. It draws every third spray, larger, and leaves holes that let flecks of light through.
    bool casting = projectionMatrix[3][3] > 0.5;
    if (own <= 0.0 || (casting && seed > 0.40)) { gl_Position = gone; return; }

    float swell = mix(smoothstep(0.0, 0.5, age), sprout(age * 1.15), 0.75), open = mix(1.0, sprout(own * 1.25), 0.85) * smoothstep(0.0, 0.12, own);
    vec3 local = mass * mix(vec3(0.35, 0.62, 0.35), vec3(1.0), swell) + spray * swell;
    vec2 wind = windAt(foot.xz + local.xz), toss = vec2(sin(uTime * 2.3 + seed * 41.0), cos(uTime * 1.9 + seed * 67.0));
    vec3 p = foot + local;
    p.xz += leaning(windAt(foot.xz), local.y, foot.xz);
    p.xz += wind * 0.13 + toss * (0.012 + 0.035 * length(wind));
    p.y -= dot(wind, n.xz) * 0.10 - toss.x * 0.012;
    float size = aSpray.w * open * uFuller * (casting ? 1.30 : 1.0);

    vec3 look = casting ? vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]) : normalize(cameraPosition - p);
    if (!casting) {
        // Leaves against the lens draw in instead of filling the picture.
        size *= smoothstep(0.55, 1.7, distance(cameraPosition, p) - size * 0.3);
        // Bushes part round whoever walks through them.
        vec2 off = p.xz - uWalker.xz; float brush = smoothstep(1.05, 0.25, length(off)) * smoothstep(1.7, 0.9, p.y - uWalker.y);
        p.xz += off / max(length(off), 0.05) * brush * 0.34; p.y -= brush * 0.10;
        if (size < 0.02) { gl_Position = gone; return; }
    }
    // Turn the card from the way its mass faces to the way it is looked at by the shortest road. It never spins as the view moves.
    vec3 from = normalize(n + (vec3(fract(seed * 13.7), fract(seed * 29.3), fract(seed * 53.9)) - 0.5) * 0.9), f = normalize(mix(from, look, 0.95) + look * 0.03);
    vec3 side = normalize(cross(from, vec3(0.36, 0.48, 0.80) + 0.001)), rise = cross(from, side), v = cross(from, f); float c = dot(from, f), k = 1.0 / max(1.0 + c, 0.06);
    side = side * c + cross(v, side) + v * dot(v, side) * k; rise = rise * c + cross(v, rise) + v * dot(v, rise) * k;
    float turn = seed * 91.0 + toss.y * (0.05 + 0.16 * length(wind)), c0 = cos(turn), s0 = sin(turn);
    vec3 out1 = (side * c0 + rise * s0) * position.x + (rise * c0 - side * s0) * position.y;

    // Each spray bulges a little of its own.
    vec3 facing = normalize(n + out1 * 0.32);
    vLight = vec4(smoothstep(-0.30, 0.92, dot(facing, uSun)) * aSkin.w, 1.0 - abs(dot(n, look)), casting ? -1.0 : smoothstep(14.0, 60.0, distance(cameraPosition, p)), exp(-own * 4.2) * step(uWave, 60.0));
    vPaint = aPaint.rgb;
    vec2 cell = vec2(floor(fract(seed * 17.3) * 2.0), floor(fract(seed * 31.7) * 2.0));
    vUv = (cell + position.xy * 0.5 + 0.5) * 0.5;
    vec3 anchor = p + n * 0.25 + uSun * aFoot.w * 1.9;
    p += out1 * size * 0.5;
    vWorld = p;
    transformedNormal = normalize((viewMatrix * vec4(uSun, 0.0)).xyz);
    mvPosition = viewMatrix * vec4(p, 1.0);
    vMagic = lamplight(mvPosition.xyz, normalize((viewMatrix * vec4(n, 0.0)).xyz));
    gl_Position = projectionMatrix * mvPosition;
    mvPosition = viewMatrix * vec4(anchor, 1.0);
    #include <shadowmap_vertex>
}`,
    fragmentShader: `
#include <common>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${NOISE}
${AIR}
uniform sampler2D uLeaves;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vPaint;
varying vec3 vMagic;
varying vec4 vLight;
void main() {
    vec4 t = texture2D(uLeaves, vUv);
    float a = clamp((t.a - 0.45) / max(fwidth(t.a), 0.001) + 0.5, 0.0, 1.0);
    if (a < 0.2) discard;
    if (vLight.z < 0.0) {
        // Drawing the shadow map. Holes line up with the sun, so flecks of light find their way through the whole crown.
        vec2 q = vWorld.xz - uSun.xz / uSun.y * vWorld.y;
        if (noise2(q * 2.1 + 3.0) * 0.60 + noise2(q * 5.1) * 0.40 + (texture2D(uLeaves, q * 0.31).r - 0.5) * 1.1 > 0.655) discard;
        gl_FragColor = vec4(1.0);
        return;
    }
    float mass = clamp(vLight.x, 0.0, 1.0), shadow = getShadowMask(), lit = mass * shadow;
    // Single leaves stand out where the sun strikes and melt together in the shade.
    float leaf = (t.r - 0.5) * mix(0.35, 1.5, smoothstep(0.10, 0.75, lit)) * (1.0 - vLight.z * 0.6);
    float light = clamp(lit + leaf * 0.62, 0.0, 1.0);
    // Golden leaves stay warm in the shade; green ones cool toward teal.
    float gold = smoothstep(0.45, 1.3, vPaint.r / max(vPaint.g, 0.001));
    vec3 c = vPaint * mix(mix(vec3(0.42, 0.78, 1.05), vec3(0.90, 0.74, 0.60), gold), vec3(1.0), smoothstep(0.0, 0.35, light + leaf * 0.2));
    c = mix(c, vPaint * mix(vec3(2.30, 1.46, 0.90), vec3(1.62, 1.75, 1.30), gold), smoothstep(0.45, 1.0, light) * (0.72 + 0.5 * (t.g - 0.5)));
    c = mix(sunlit(c, light), c * mix(vec3(0.54, 0.44, 0.30), uSunTint, light), gold);
    // Looking toward the sun, the thin rim of the crown glows.
    float glow = pow(max(0.0, dot(normalize(vWorld - cameraPosition), uSun)), 3.0);
    c += vPaint * vec3(1.9, 1.5, 0.5) * glow * (0.10 + 0.90 * vLight.y * vLight.y) * (0.5 + t.r) * shadow * 0.7;
    c += vPaint * vMagic * 1.4 + (vPaint * 4.5 + vec3(0.42, 0.46, 0.08)) * vLight.w * (0.15 + 1.1 * t.r);
    gl_FragColor = vec4(inHaze(c, vWorld), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}`,
});

/** One plant on its way into a `Foliage`. `clear` is how far toward the sun its own leaves reach; only the first `heavy` masses throw shade within the crown. */
                                                                                                                                                                                                                            

const n = new Vector3();

/** Every spray of one kind of growth, drawn in a single call. */
export class Foliage {
                     data = [new Floats(), new Floats(), new Floats(), new Floats(), new Floats()];
    mesh = null;
    count = 0;

    /** Cover the masses of a plant with `count` sprays, by area, leaving out what would be buried. */
    add(p) {
        // The masses laid out flat, with the way to the sun as each one sees it. This loop runs some fifty thousand times at the start.
        const all = p.masses.length, heavy = Math.min(all, p.heavy ?? all), near = [];
        const mx = new Float64Array(all), my = new Float64Array(all), mz = new Float64Array(all), wide1 = new Float64Array(all), high1 = new Float64Array(all);
        for (let j = 0; j < all; j++) { const m = p.masses[j]; mx[j] = m.x; my[j] = m.y; mz[j] = m.z; wide1[j] = 1 / m.r; high1[j] = 1 / m.h; }
        const dice = p.dice, area = p.masses.reduce((sum, m) => sum + m.r * (m.r + m.h), 0);
        for (let own = 0; own < all; own++) {
            const m = p.masses[own];
            near.length = 0;
            for (let j = 0; j < all; j++) { const o = p.masses[j], dx = o.x - m.x, dy = o.y - m.y, dz = o.z - m.z, reach = (o.r + m.r) * 1.2; if (j !== own && dx * dx + dy * dy + dz * dz < reach * reach) { near.push(j); } }
            const many = Math.round(p.count * m.r * (m.r + m.h) / area), turn = dice.range(0, 6.28);
            for (let i = 0; i < many; i++) {
                // An even spread over the mass, shaken a little. One spray in five sits deeper and closes the gaps.
                const inner = i % 5 === 4, v = 1 - 2 * (i + dice.range(0.1, 0.9)) / many, a = turn + i * 2.39996 + dice.range(-0.25, 0.25), f = Math.sqrt(1 - v * v);
                // Lumps on the mass, and now and then a sprig that sticks out.
                const lump = 1 + 0.10 * Math.sin(a * 3 + turn) * f + 0.09 * Math.sin(a * 5 - v * 6 + turn * 2) * f, sprig = !inner && dice.next() < 0.10;
                const far = (inner ? dice.range(0.52, 0.72) : sprig ? dice.range(1.05, 1.16) : dice.range(0.82, 1.03)) * lump, dx = Math.cos(a) * f * m.r * far, dz = Math.sin(a) * f * m.r * far, dy = v * m.h * far;
                const x = m.x + dx, y = m.y + dy, z = m.z + dz;
                // Leaves of a bush stop at the ground.
                if (p.floor !== undefined && y < p.floor + p.spray * 0.18) { continue; }
                let buried = false, sun = 0, open = 0;
                for (const j of near) { const a1 = (x - mx[j]) * wide1[j], b1 = (y - my[j]) * high1[j], c1 = (z - mz[j]) * wide1[j]; if (a1 * a1 + b1 * b1 + c1 * c1 < 0.5476) { buried = true; break; } }
                if (buried) { continue; }
                // How much leaf lies toward the sun, and overhead: the chord of a ray through each mass.
                for (let j = 0; j < heavy; j++) {
                    const w = wide1[j], h = high1[j], qx = (x - mx[j]) * w, qy = (y - my[j]) * h, qz = (z - mz[j]) * w, c1 = qx * qx + qy * qy + qz * qz - 0.90;
                    const ux = SUN.x * w, uy = SUN.y * h, uz = SUN.z * w, k1 = ux * ux + uy * uy + uz * uz, b1 = qx * ux + qy * uy + qz * uz, e1 = b1 * b1 - k1 * c1;
                    if (e1 > 0) { const root = Math.sqrt(e1); sun += (Math.max(0, root - b1) - Math.max(0, -root - b1)) / k1; }
                    const b2 = qy * h, k2 = h * h, e2 = b2 * b2 - k2 * c1;
                    if (e2 > 0) { const root = Math.sqrt(e2); open += (Math.max(0, root - b2) - Math.max(0, -root - b2)) / k2; }
                }
                n.set(dx / m.r, dy / m.h, dz / m.r).normalize().multiplyScalar(0.72);
                const ox = x - p.middle.x, oy = y - p.middle.y, oz = z - p.middle.z, wide = Math.sqrt(ox * ox + oy * oy + oz * oz) + 0.001;
                n.x += ox / wide * 0.38; n.y += oy / wide * 0.38 + 0.06; n.z += oz / wide * 0.38;
                n.normalize();
                const reach = p.clear, dim = 0.52 + 0.48 * Math.exp(-open * 0.9 / reach), low = p.floor === undefined ? 1 : 0.66 + 0.34 * Math.min(1, y / (p.clear * 0.55)), tone = dim * low * dice.range(0.90, 1.10);
                this.data[0].put4(p.x, p.y, p.z, reach);
                this.data[1].put4(m.x, m.y, m.z, p.wake(m.y) + dice.range(0, 0.05));
                this.data[2].put4(dx, dy, dz, p.spray * (inner ? 1.15 : sprig ? dice.range(0.55, 0.72) : dice.range(0.72, 1.16)));
                this.data[3].put4(n.x, n.y, n.z, Math.exp(-sun * 1.5 / reach));
                this.data[4].put4(p.tint.r * tone * dice.range(0.92, 1.08), p.tint.g * tone, p.tint.b * tone, dice.next());
            }
        }
    }

    /** Where the next spray goes. With `copy`, marks out a plant. */
    get next() { return this.data[0].length / 4; }

    /**
     * Copy the sprays `from` up to `to` of `other` to a new foot: `size` times as large, `tall` times as high for its width,
     * its colours multiplied by `tint`. A `share` below 1 leaves some out and draws the rest bigger, for a tree far away.
     */
    copy(other, from, to, x, y, z, size, tall, tint, share) {
        const [foot, mass, spray, skin, paint] = this.data, [foot0, mass0, spray0, skin0, paint0] = other.data, up = size * tall, wide = size / Math.sqrt(share);
        const m = mass0.data, d = spray0.data, n1 = skin0.data, c = paint0.data, r = tint.r, g = tint.g, b = tint.b, shift = x * 7.31 + 1000 - Math.floor(x * 7.31 + 1000);
        for (let j = from; j < to; j++) {
            const i = j * 4, part = j * 0.618034;
            if (share < 1 && part - Math.floor(part) >= share) { continue; }
            const own = c[i + 3] + shift;
            foot.put4(x, y, z, foot0.data[i + 3] * size);
            mass.put4(m[i] * size, m[i + 1] * up, m[i + 2] * size, m[i + 3]);
            spray.put4(d[i] * size, d[i + 1] * up, d[i + 2] * size, d[i + 3] * wide);
            skin.put4(n1[i], n1[i + 1], n1[i + 2], n1[i + 3]);
            paint.put4(c[i] * r, c[i + 1] * g, c[i + 2] * b, own < 1 ? own : own - 1);
        }
    }

    /** Hand it all to the graphics card. Sprays are shuffled, so that drawing half of them thins everything evenly. */
    build(name, casts) {
        const total = this.data[0].length / 4, card = new BufferGeometry(), dice = new Dice(5), order = [];
        for (let i = 0; i < total; i++) { order.push(i); }
        for (let i = total - 1; i > 0; i--) { const j = Math.floor(dice.next() * (i + 1)), k = order[i]; order[i] = order[j]; order[j] = k; }
        card.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
        card.setIndex([0, 1, 2, 0, 2, 3]);
        ["aFoot", "aMass", "aSpray", "aSkin", "aPaint"].forEach((key, i) => {
            const from = this.data[i].data, to = new Float32Array(total * 4);
            for (let j = 0; j < total; j++) { const s = order[j] * 4, d = j * 4; to[d] = from[s]; to[d + 1] = from[s + 1]; to[d + 2] = from[s + 2]; to[d + 3] = from[s + 3]; }
            card.setAttribute(key, new InstancedBufferAttribute(to, 4));
            this.data[i] = new Floats();
        });
        const mesh = new InstancedMesh(card, paint, total);
        mesh.name = name;
        mesh.frustumCulled = false;
        mesh.castShadow = casts;
        mesh.receiveShadow = true;
        scene.add(mesh);
        this.mesh = mesh;
        this.count = total;
        return mesh;
    }

    /** Half the sprays, each larger, for the light picture. */
    thin() {
        const rich = settings.rich;
        if (this.mesh !== null) { this.mesh.count = rich ? this.count : Math.round(this.count * 0.5); this.mesh.visible = drawn(); }
        fuller.value = rich ? 1 : 1.32;
    }
}
