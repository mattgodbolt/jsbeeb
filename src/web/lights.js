/** The machine's front-panel lights. */
export const Light = Object.freeze({
    cassette: "cassette",
    capsLock: "capsLock",
    shiftLock: "shiftLock",
    drive0: "drive0",
    drive1: "drive1",
    network: "network",
});

/** The lights a `model` built as `processor` has: the Atom has no keyboard lights, and Econet only when fitted. */
export function fittedLights(model, processor) {
    const lights = [Light.cassette];
    if (model.hasDiscDrives) lights.push(Light.drive0, Light.drive1);
    if (!model.isAtom) lights.push(Light.capsLock, Light.shiftLock);
    if (!model.isAtom && processor.econet) lights.push(Light.network);
    return Object.freeze(lights);
}

function isLit(processor, light) {
    switch (light) {
        case Light.cassette:
            return processor.tapeInterface.motorOn;
        case Light.capsLock:
            return processor.sysvia.capsLockLight;
        case Light.shiftLock:
            return processor.sysvia.shiftLockLight;
        case Light.drive0:
            return processor.fdc.motorOn[0];
        case Light.drive1:
            return processor.fdc.motorOn[1];
        case Light.network:
            return processor.econet.activityLight();
        default:
            throw new Error(`Unknown light: ${light}`);
    }
}

/** Which of the `fitted` lights are on now. */
export function litLights(processor, fitted) {
    return new Set(fitted.filter((light) => isLit(processor, light)));
}

/** The lights that are on changed; `lit` is the Set of those now on. */
export class LightsEvent extends Event {
    static type = "lights";

    constructor(lit) {
        super(LightsEvent.type);
        this.lit = lit;
    }
}
