import * as THREE from "three";
import { ARENA_RADIUS } from "@/sim/expedition/catalog";
import { addInk, noInk, toon } from "./toon";

/*
 * Lab bench set dressing around the petri dish (render only, no collision):
 * pipette tips, glass slides, tweezers, a sample-vial rack, a beaker, a
 * notebook with a pencil, and a strip of lab tape on the dish rim.
 * All toon-shaded + inked to match the units. Kept outside the arena so it
 * never hides gameplay.
 */

const R = ARENA_RADIUS;

function place(obj: THREE.Object3D, angleDeg: number, dist: number, yaw = 0, lift = 0) {
  const a = (angleDeg * Math.PI) / 180;
  obj.position.set(Math.cos(a) * dist, obj.position.y + lift, Math.sin(a) * dist);
  obj.rotation.y = yaw;
  return obj;
}

function pipetteTip(color: string): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.05, 2.4, 16), toon(color));
  body.rotation.z = Math.PI / 2;
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.06, 6, 18), toon("#F5F0E4"));
  collar.rotation.y = Math.PI / 2;
  collar.position.x = -1.2;
  g.add(body, collar);
  g.position.y = 0.32;
  return g;
}

function slide(): THREE.Group {
  const g = new THREE.Group();
  const glass = noInk(
    new THREE.Mesh(
      new THREE.BoxGeometry(5.2, 0.08, 1.9),
      new THREE.MeshBasicMaterial({ color: "#BFE9E3", transparent: true, opacity: 0.28, depthWrite: false })
    )
  );
  const frost = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.1, 1.9), toon("#F5F0E4"));
  frost.position.x = -1.95;
  const smear = noInk(new THREE.Mesh(new THREE.CircleGeometry(0.55, 20), new THREE.MeshBasicMaterial({ color: "#D9A35B", transparent: true, opacity: 0.45, depthWrite: false })));
  smear.rotation.x = -Math.PI / 2;
  smear.position.set(0.7, 0.05, 0);
  g.add(glass, frost, smear);
  g.position.y = 0.04;
  return g;
}

function tweezers(): THREE.Group {
  const g = new THREE.Group();
  const mat = toon("#C9D2D6");
  for (const s of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.12, 0.28), mat);
    arm.position.set(0, 0.12, s * 0.28);
    arm.rotation.y = s * 0.05;
    g.add(arm);
  }
  const tip = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.5), mat);
  tip.position.x = -3.2;
  g.add(tip);
  return g;
}

function vialRack(): THREE.Group {
  const g = new THREE.Group();
  const block = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.9, 1.8), toon("#E0384A"));
  block.position.y = 0.45;
  g.add(block);
  const caps = ["#F2B64B", "#4F86E8", "#7DB83A", "#F5F0E4", "#EE7A33"];
  caps.forEach((c, i) => {
    const x = -2.5 + i * 1.25;
    const vial = noInk(
      new THREE.Mesh(
        new THREE.CylinderGeometry(0.36, 0.36, 2.2, 14),
        new THREE.MeshBasicMaterial({ color: "#D8F2EE", transparent: true, opacity: 0.35, depthWrite: false })
      )
    );
    vial.position.set(x, 1.4, 0);
    const liquid = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.9 + (i % 3) * 0.3, 14), toon(c, c, 0.25));
    liquid.position.set(x, 0.95 + (i % 3) * 0.15, 0);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.4, 14), toon(c));
    cap.position.set(x, 2.65, 0);
    g.add(vial, liquid, cap);
  });
  return g;
}

function beaker(): THREE.Group {
  const g = new THREE.Group();
  const glass = noInk(
    new THREE.Mesh(
      new THREE.CylinderGeometry(1.6, 1.6, 3.6, 28, 1, true),
      new THREE.MeshBasicMaterial({ color: "#D8F2EE", transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })
    )
  );
  glass.position.y = 1.8;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.07, 6, 36), toon("#E6F7F4"));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 3.6;
  const fluid = new THREE.Mesh(new THREE.CylinderGeometry(1.52, 1.52, 1.4, 28), toon("#A3E36A", "#A3E36A", 0.35));
  fluid.position.y = 0.72;
  g.add(glass, rim, fluid);
  for (let i = 0; i < 4; i++) {
    const tick = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.5), toon("#F5F0E4"));
    tick.position.set(1.61, 1.0 + i * 0.6, 0);
    g.add(noInk(tick));
  }
  return g;
}

function notebook(): THREE.Group {
  const g = new THREE.Group();
  const cover = new THREE.Mesh(new THREE.BoxGeometry(7, 0.3, 5), toon("#2E4A55"));
  cover.position.y = 0.15;
  const pages = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.12, 4.7), toon("#F5F0E4"));
  pages.position.y = 0.36;
  g.add(cover, pages);
  // a scribbled NAND diagram on the page
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 360;
  const x = c.getContext("2d")!;
  x.fillStyle = "#F5F0E4";
  x.fillRect(0, 0, 512, 360);
  x.strokeStyle = "rgba(60,90,110,0.35)";
  for (let y = 30; y < 360; y += 28) {
    x.beginPath();
    x.moveTo(0, y);
    x.lineTo(512, y);
    x.stroke();
  }
  x.strokeStyle = "#2E4A55";
  x.lineWidth = 5;
  const gate = (gx: number, gy: number) => {
    x.beginPath();
    x.moveTo(gx, gy - 30);
    x.lineTo(gx + 40, gy - 30);
    x.arc(gx + 40, gy, 30, -Math.PI / 2, Math.PI / 2);
    x.lineTo(gx, gy + 30);
    x.closePath();
    x.stroke();
    x.beginPath();
    x.arc(gx + 80, gy, 9, 0, Math.PI * 2);
    x.stroke();
  };
  gate(120, 120);
  gate(120, 250);
  gate(300, 185);
  x.beginPath();
  x.moveTo(209, 120); x.lineTo(250, 120); x.lineTo(250, 170); x.lineTo(300, 170);
  x.moveTo(209, 250); x.lineTo(250, 250); x.lineTo(250, 200); x.lineTo(300, 200);
  x.moveTo(40, 105); x.lineTo(120, 105); x.moveTo(40, 135); x.lineTo(120, 135);
  x.moveTo(40, 235); x.lineTo(120, 235); x.moveTo(40, 265); x.lineTo(120, 265);
  x.moveTo(389, 185); x.lineTo(470, 185);
  x.stroke();
  x.fillStyle = "#E0384A";
  x.font = "700 30px system-ui, sans-serif";
  x.fillText("fly-08", 380, 60);
  const page = noInk(new THREE.Mesh(new THREE.PlaneGeometry(6.2, 4.4), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c) })));
  page.rotation.x = -Math.PI / 2;
  page.position.y = 0.43;
  g.add(page);
  const pencil = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 6.4, 6), toon("#F2B64B"));
  pencil.rotation.z = Math.PI / 2;
  pencil.rotation.y = 0.5;
  pencil.position.set(0.5, 0.62, 2.9);
  const lead = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 6), toon("#3B3D45"));
  lead.rotation.z = -Math.PI / 2;
  lead.position.set(3.45, 0, 0);
  pencil.add(lead);
  g.add(pencil);
  return g;
}

function tapeLabel(): THREE.Mesh {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 96;
  const x = c.getContext("2d")!;
  x.fillStyle = "#F2E2B0";
  x.fillRect(0, 0, 512, 96);
  x.fillStyle = "#2E4A55";
  x.font = "800 50px system-ui, sans-serif";
  x.textBaseline = "middle";
  x.fillText("TAPEFLY  ·  DISH 08", 22, 50);
  const tape = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.1), toon("#FFFFFF"));
  (tape.material as THREE.MeshToonMaterial).map = new THREE.CanvasTexture(c);
  return tape;
}

export function buildLabProps(scene: THREE.Scene) {
  const g = new THREE.Group();
  g.add(place(pipetteTip("#F2B64B"), 200, R + 4.2, 0.6));
  g.add(place(pipetteTip("#4F86E8"), 208, R + 5.4, 0.2));
  g.add(place(pipetteTip("#F2B64B"), 330, R + 4.6, -0.4));
  g.add(place(slide(), 25, R + 5.5, -0.9));
  g.add(place(slide(), 35, R + 7.5, -1.3, 0.09));
  g.add(place(tweezers(), 150, R + 5.0, 0.35));
  g.add(place(vialRack(), 255, R + 6.5, 0.1));
  g.add(place(beaker(), 300, R + 6.5));
  g.add(place(notebook(), 95, R + 8.5, 0.15));
  // lab tape on the dish wall, facing the camera side
  const tape = noInk(tapeLabel());
  tape.position.set(0, 1.25, R + 0.22);
  g.add(tape);
  addInk(g);
  scene.add(g);
  return g;
}
