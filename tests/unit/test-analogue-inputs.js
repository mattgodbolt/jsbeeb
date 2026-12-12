// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AnalogueInputs, MicrophoneState, ScreenClickEvent } from "../../src/web/analogue-inputs.js";
import { Adc } from "../../src/adc.js";
import { AmxButtons } from "../../src/amx-mouse.js";
import { Scheduler } from "../../src/scheduler.js";
import { domFromIndexHtml, teardownDom } from "./helpers.js";

describe("AnalogueInputs", () => {
    let deps;
    let channels;
    let notices;
    let microphone;

    beforeEach(() => {
        vi.useFakeTimers();
        domFromIndexHtml("cub-monitor");
        notices = [];
        microphone = [];
        const adconverter = new Adc({}, new Scheduler());
        channels = adconverter.channelSources;
        deps = {
            processor: {
                model: { hasAdc: true },
                adconverter,
                sysvia: { setJoystickButton: vi.fn() },
                touchScreen: { onMouse: vi.fn() },
            },
            screenCanvas: document.getElementById("screen"),
            monitor: document.getElementById("cub-monitor"),
            keyTarget: document,
            getGamepads: () => [],
            audioHandler: { tryResume: vi.fn() },
            onNotice: ({ message }) => notices.push(message),
            onMicrophone: (state, reason) => microphone.push(reason === undefined ? state : [state, reason]),
        };
    });

    afterEach(teardownDom);

    const make = () => new AnalogueInputs(deps);

    describe("who feeds the analogue channels", () => {
        it("gives every channel to the gamepad by default", () => {
            const inputs = make();
            inputs.updateAdcSources(false, undefined);
            for (let ch = 0; ch < 4; ch++) expect(channels[ch]).toBe(inputs.gamepadSource);
        });

        it("gives the mouse joystick channels 0 and 1 when enabled", () => {
            const inputs = make();
            inputs.updateAdcSources(true, undefined);
            expect(channels[0]).toBe(inputs.mouseJoystickSource);
            expect(channels[1]).toBe(inputs.mouseJoystickSource);
            expect(channels[2]).toBe(inputs.gamepadSource);
        });

        it("lets the microphone take any channel, even from the mouse", () => {
            const inputs = make();
            inputs.updateAdcSources(true, 1);
            expect(channels[0]).toBe(inputs.mouseJoystickSource);
            expect(channels[1]).toBe(inputs.microphoneInput);
        });

        it("lets the microphone take the first and last channels", () => {
            const inputs = make();
            inputs.updateAdcSources(false, 0);
            expect(channels[0]).toBe(inputs.microphoneInput);
            inputs.updateAdcSources(false, 3);
            expect(channels[3]).toBe(inputs.microphoneInput);
        });

        it("keeps the microphone running through every reroute until it is turned off", () => {
            const inputs = make();
            inputs.updateAdcSources(true, 0);
            const disposeMicrophone = vi.spyOn(inputs.microphoneInput, "dispose");
            inputs.updateAdcSources(false, 0);
            inputs.updateAdcSources(false, 3);
            inputs.updateAdcSources(true, 0);
            expect(disposeMicrophone).not.toHaveBeenCalled();
            expect(channels[0]).toBe(inputs.microphoneInput);
            expect(inputs.mouseJoystickSource.isEnabled()).toBe(true);
            inputs.updateAdcSources(true, undefined);
            expect(disposeMicrophone).toHaveBeenCalledTimes(1);
        });

        it("refuses a channel that does not exist, says so, and never asks for the microphone", async () => {
            const inputs = make();
            const initialise = vi.spyOn(inputs.microphoneInput, "initialise");
            inputs.updateAdcSources(false, 5);
            await inputs.setupMicrophone();
            for (let ch = 0; ch < 4; ch++) expect(channels[ch]).toBe(inputs.gamepadSource);
            expect(notices).toEqual([expect.stringContaining("no analogue channel 5")]);
            expect(microphone).toEqual([MicrophoneState.noChannel]);
            expect(initialise).not.toHaveBeenCalled();
        });
    });

    describe("the mouse on the monitor", () => {
        const mouse = (type) => {
            const event = new MouseEvent(type, { bubbles: true, cancelable: true, buttons: 1, button: 0 });
            document.getElementById("cub-monitor").dispatchEvent(event);
            return event;
        };

        it("wakes the audio and feeds the touchscreen", () => {
            make();
            const event = mouse("mousedown");
            expect(deps.audioHandler.tryResume).toHaveBeenCalled();
            expect(deps.processor.touchScreen.onMouse).toHaveBeenCalled();
            expect(event.defaultPrevented).toBe(true);
        });

        it("drives the mouse joystick's button only when it is enabled", () => {
            const inputs = make();
            const down = vi.spyOn(inputs.mouseJoystickSource, "onMouseDown");
            mouse("mousedown");
            expect(down).not.toHaveBeenCalled();

            inputs.updateAdcSources(true, undefined);
            vi.spyOn(inputs.mouseJoystickSource, "isEnabled").mockReturnValue(true);
            mouse("mousedown");
            expect(down).toHaveBeenCalledWith(0);
        });

        it("offers a left click to its listeners first, and gives the machine only those they leave", () => {
            const inputs = make();
            const offered = vi.fn((click) => click.preventDefault());
            inputs.addEventListener(ScreenClickEvent.type, offered);
            const taken = mouse("mousedown");
            expect(offered).toHaveBeenCalledTimes(1);
            expect(offered.mock.calls[0][0].mouseEvent).toBe(taken);
            expect(deps.processor.touchScreen.onMouse).not.toHaveBeenCalled();
            expect(taken.defaultPrevented).toBe(true);
            mouse("mousemove");
            expect(offered).toHaveBeenCalledTimes(1);
            expect(deps.processor.touchScreen.onMouse).toHaveBeenCalledTimes(1);
        });

        it.each([
            ["keeps the browser's menu off the screen when a listener takes a right click", true],
            ["leaves the browser's menu to a right click no listener takes", false],
        ])("%s", (_, taken) => {
            const inputs = make();
            const offered = [];
            inputs.addEventListener(ScreenClickEvent.type, (click) => {
                offered.push(click.mouseEvent);
                if (taken) click.preventDefault();
            });
            const event = mouse("contextmenu");
            expect(offered).toEqual([event]);
            expect(event.defaultPrevented).toBe(taken);
        });
    });

    describe("the AMX mouse", () => {
        const ScreenWidth = 896;
        let amxMouse;
        let monitor;

        const send = (type, { button = 0, buttons = 0, movementX = 0, movementY = 0 } = {}) => {
            const event = new MouseEvent(type, { bubbles: true, cancelable: true, button, buttons });
            Object.defineProperties(event, { movementX: { value: movementX }, movementY: { value: movementY } });
            monitor.dispatchEvent(event);
        };
        const settled = async () => {
            for (let i = 0; i < 10; ++i) await null;
        };
        const lockTo = (element) =>
            Object.defineProperty(document, "pointerLockElement", { value: element, configurable: true });

        beforeEach(() => {
            amxMouse = { move: vi.fn(), setButtons: vi.fn() };
            deps.processor.amxMouse = amxMouse;
            monitor = document.getElementById("cub-monitor");
            monitor.requestPointerLock = vi.fn(async () => lockTo(monitor));
            document.exitPointerLock = vi.fn();
            vi.spyOn(deps.screenCanvas, "getBoundingClientRect").mockReturnValue({ width: ScreenWidth });
        });

        afterEach(() => {
            lockTo(null);
            delete document.exitPointerLock;
        });

        it("moves the mouse and places touches as on an uncropped screen", () => {
            const rect = { left: 0, top: 0, width: ScreenWidth, height: ScreenWidth };
            vi.spyOn(deps.screenCanvas, "getBoundingClientRect").mockReturnValue(rect);
            const moved = (uncroppedPoint) => {
                deps.uncroppedPoint = uncroppedPoint;
                const inputs = make();
                amxMouse.move.mockClear();
                deps.processor.touchScreen.onMouse.mockClear();
                send("mousemove", { movementX: 200, clientX: 0 });
                inputs.dispose();
                return [amxMouse.move.mock.calls[0][0], deps.processor.touchScreen.onMouse.mock.calls[0][0]];
            };
            const [whole] = moved(undefined);
            expect(moved(({ x, y }) => ({ x: 0.25 + x / 2, y }))).toEqual([whole / 2, 0.25]);
        });

        it("locks the pointer with the first click, which presses nothing, and presses buttons after", () => {
            make();
            send("mousedown", { buttons: 1 });
            expect(monitor.requestPointerLock).toHaveBeenCalledTimes(1);
            expect(amxMouse.setButtons).not.toHaveBeenCalled();
            lockTo(monitor);
            send("mouseup");
            send("mousedown", { buttons: 1 | 2 | 4 });
            expect(amxMouse.setButtons.mock.calls).toEqual([
                [0],
                [AmxButtons.left | AmxButtons.right | AmxButtons.middle],
            ]);
        });

        it("leaves a right click on the unlocked screen to the right-click menu", () => {
            make();
            send("mousedown", { button: 2, buttons: 2 });
            expect(monitor.requestPointerLock).not.toHaveBeenCalled();
            expect(amxMouse.setButtons).not.toHaveBeenCalled();
        });

        it.each([
            [
                "reports a pointerlockerror, as Firefox does",
                () => {
                    monitor.requestPointerLock = vi.fn();
                    send("mousedown", { buttons: 1 });
                    document.dispatchEvent(new Event("pointerlockerror"));
                },
            ],
            [
                "rejects the request",
                () => {
                    monitor.requestPointerLock = vi.fn(() => Promise.reject(new Error("refused")));
                    send("mousedown", { buttons: 1 });
                },
            ],
        ])(
            "presses a button with each click after the browser %s, asking for the lock again with a left click",
            async (_, refuse) => {
                make();
                refuse();
                await settled();
                amxMouse.setButtons.mockClear();
                monitor.requestPointerLock = vi.fn(async () => {});
                send("mousedown", { button: 2, buttons: 2 });
                expect(monitor.requestPointerLock).not.toHaveBeenCalled();
                send("mousedown", { button: 0, buttons: 1 | 2 });
                expect(monitor.requestPointerLock).toHaveBeenCalledTimes(1);
                expect(amxMouse.setButtons.mock.calls).toEqual([
                    [AmxButtons.right],
                    [AmxButtons.left | AmxButtons.right],
                ]);
            },
        );

        it("lets go of the buttons as the lock goes, and locks again with the next click", () => {
            make();
            lockTo(monitor);
            document.dispatchEvent(new Event("pointerlockchange"));
            send("mousedown", { buttons: 1 });
            lockTo(null);
            document.dispatchEvent(new Event("pointerlockchange"));
            expect(amxMouse.setButtons).toHaveBeenLastCalledWith(0);
            amxMouse.setButtons.mockClear();
            send("mousedown", { buttons: 1 });
            expect(monitor.requestPointerLock).toHaveBeenCalledTimes(1);
            expect(amxMouse.setButtons).not.toHaveBeenCalled();
        });

        it("moves as far as the pointer moves across the screen, up as it goes up, keeping what is left over", () => {
            make();
            for (let i = 0; i < 3; ++i) send("mousemove", { movementX: 0.2, movementY: -0.2 });
            send("mousemove", { movementX: -ScreenWidth / 2 });
            expect(amxMouse.move.mock.calls).toEqual([
                [1, 1],
                [-895, 0],
            ]);
        });

        it("presses a button with each click where the browser has no pointer lock", () => {
            delete monitor.requestPointerLock;
            make();
            send("mousedown", { buttons: 4 });
            expect(amxMouse.setButtons).toHaveBeenCalledWith(AmxButtons.middle);
        });

        it("takes nothing from the mouse or the pointer lock once disposed", () => {
            make().dispose();
            lockTo(monitor);
            document.dispatchEvent(new Event("pointerlockchange"));
            lockTo(null);
            document.dispatchEvent(new Event("pointerlockchange"));
            send("mousedown", { buttons: 1 });
            send("mousemove", { movementX: 100 });
            expect(monitor.requestPointerLock).not.toHaveBeenCalled();
            expect(amxMouse.setButtons).not.toHaveBeenCalled();
            expect(amxMouse.move).not.toHaveBeenCalled();
            expect(deps.audioHandler.tryResume).not.toHaveBeenCalled();
        });

        const lockChanges = (element) => {
            lockTo(element);
            document.dispatchEvent(new Event("pointerlockchange"));
        };
        it.each([
            ["lets go of the pointer lock it asked for", () => send("mousedown", { buttons: 1 }), [[]]],
            ["leaves another machine's lock on the same element alone", () => lockChanges(monitor), []],
            ["leaves another element's pointer lock alone", () => lockChanges(document.body), []],
        ])("%s when disposed", async (_, before, exits) => {
            const inputs = make();
            await before();
            await settled();
            inputs.dispose();
            expect(document.exitPointerLock.mock.calls).toEqual(exits);
        });

        const refuseOne = () => document.dispatchEvent(new Event("pointerlockerror"));
        it.each([
            ["before", () => (refuseOne(), lockChanges(monitor))],
            ["after", () => (lockChanges(monitor), refuseOne())],
        ])(
            "keeps the lock two machines asked for until both are disposed, one's refusal heard %s the other's lock",
            (_, answer) => {
                monitor.requestPointerLock = vi.fn();
                const first = make();
                const second = make();
                send("mousedown", { buttons: 1 });
                answer();
                first.dispose();
                expect(document.exitPointerLock).not.toHaveBeenCalled();
                second.dispose();
                expect(document.exitPointerLock).toHaveBeenCalledOnce();
            },
        );

        it.each([
            ["lets go of a lock granted after the machine that asked was disposed", () => {}, () => {}, 1],
            [
                "leaves alone a later lock when the request was refused before the machine was disposed",
                refuseOne,
                () => {},
                0,
            ],
            [
                "leaves alone a later lock when the request was refused after the machine was disposed",
                () => {},
                refuseOne,
                0,
            ],
        ])("%s", (_, beforeDisposal, afterDisposal, exits) => {
            monitor.requestPointerLock = vi.fn();
            const inputs = make();
            send("mousedown", { buttons: 1 });
            beforeDisposal();
            inputs.dispose();
            afterDisposal();
            lockChanges(monitor);
            expect(document.exitPointerLock).toHaveBeenCalledTimes(exits);
        });

        it.each([
            ["another element's lock changes", vi.fn(), () => lockChanges(document.body)],
            [
                "another request is refused, where the browser returns a promise",
                vi.fn(() => Promise.resolve().then(() => lockTo(monitor))),
                refuseOne,
            ],
        ])("lets go of a lock granted after disposal even if, while it waits, %s", async (_, ask, meanwhile) => {
            monitor.requestPointerLock = ask;
            const inputs = make();
            send("mousedown", { buttons: 1 });
            meanwhile();
            inputs.dispose();
            meanwhile();
            await settled();
            if (document.pointerLockElement !== monitor) lockChanges(monitor);
            expect(document.exitPointerLock).toHaveBeenCalledOnce();
        });

        it("still takes the next click to lock the pointer after refusals that were not this machine's", () => {
            monitor.requestPointerLock = vi.fn();
            make();
            refuseOne();
            send("mousedown", { buttons: 1 });
            expect(amxMouse.setButtons).not.toHaveBeenCalled();
            lockChanges(monitor);
            refuseOne();
            lockChanges(null);
            amxMouse.setButtons.mockClear();
            send("mousedown", { buttons: 1 });
            expect(monitor.requestPointerLock).toHaveBeenCalledTimes(2);
            expect(amxMouse.setButtons).not.toHaveBeenCalled();
        });

        it("when disposed, lets go of a lock it asked for before hearing that the previous lock had ended", () => {
            monitor.requestPointerLock = vi.fn();
            const inputs = make();
            send("mousedown", { buttons: 1 });
            lockChanges(null);
            lockChanges(monitor);
            inputs.dispose();
            expect(document.exitPointerLock).toHaveBeenCalledOnce();
        });

        it("takes nothing from the mouse where the machine has none", () => {
            delete deps.processor.amxMouse;
            make();
            send("mousedown", { buttons: 1 });
            expect(monitor.requestPointerLock).not.toHaveBeenCalled();
        });
    });

    describe("a microphone waiting for access", () => {
        it("reads as silence on the channel it was given", () => {
            const inputs = make();
            inputs.updateAdcSources(false, 2);
            expect(channels[2].getValue(2)).toBe(0);
        });
    });

    describe("a microphone with access", () => {
        const Silence = 128;
        let getUserMedia;
        let stopTrack;

        beforeEach(() => {
            stopTrack = vi.fn();
            getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop: stopTrack }] }));
            vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
            vi.stubGlobal(
                "AudioContext",
                class {
                    state = "running";
                    createAnalyser = () => ({
                        frequencyBinCount: 4,
                        getByteTimeDomainData: (data) => data.fill(Silence),
                    });
                    createMediaStreamSource = () => ({ connect() {}, disconnect() {} });
                    close = async () => {};
                },
            );
        });

        it("keeps its stream when it moves to another channel, and stops it when turned off", async () => {
            const inputs = make();
            inputs.updateAdcSources(false, 2);
            await inputs.setupMicrophone();
            inputs.updateAdcSources(false, 3);
            await inputs.setupMicrophone();
            expect(getUserMedia).toHaveBeenCalledTimes(1);
            expect(channels[3].getValue(3)).toBe(0);
            expect(stopTrack).not.toHaveBeenCalled();
            inputs.updateAdcSources(false, undefined);
            expect(stopTrack).toHaveBeenCalledTimes(1);
        });

        it("stops its stream when disposed, and no longer resumes on a click", async () => {
            const inputs = make();
            inputs.updateAdcSources(false, 2);
            await inputs.setupMicrophone();
            const resumeOnClick = vi.spyOn(inputs, "ensureMicrophoneRunning");

            inputs.dispose();
            document.body.click();

            expect(stopTrack).toHaveBeenCalledTimes(1);
            expect(resumeOnClick).not.toHaveBeenCalled();
        });

        it("shares an in-flight permission request when the microphone moves channels", async () => {
            const pending = [];
            const stopped = [];

            getUserMedia.mockImplementation(
                () =>
                    new Promise((resolve) => {
                        const stop = vi.fn();
                        stopped.push(stop);
                        pending.push(() => resolve({ getTracks: () => [{ stop }] }));
                    }),
            );

            const inputs = make();
            inputs.updateAdcSources(false, 2);

            const firstSetup = inputs.setupMicrophone();

            inputs.updateAdcSources(false, 3);

            const secondSetup = inputs.setupMicrophone();

            pending.forEach((resolve) => resolve());

            await Promise.all([firstSetup, secondSetup]);

            inputs.updateAdcSources(false, undefined);

            expect(getUserMedia).toHaveBeenCalledTimes(1);
            expect(stopped).toHaveLength(1);
            expect(stopped[0]).toHaveBeenCalledOnce();
        });

        describe("turned off during the permission prompt", () => {
            const grants = [];
            const denials = [];
            const stops = [];
            const state = () => microphone.at(-1);

            beforeEach(() => {
                grants.length = denials.length = stops.length = 0;
                getUserMedia.mockImplementation(
                    () =>
                        new Promise((resolve, reject) => {
                            const stop = vi.fn();
                            stops.push(stop);
                            grants.push(() => resolve({ getTracks: () => [{ stop }] }));
                            denials.push(() => reject(new Error("Permission denied")));
                        }),
                );
            });

            const turnOn = (inputs, channel) => {
                inputs.updateAdcSources(false, channel);
                return channel === undefined ? Promise.resolve() : inputs.setupMicrophone();
            };

            it.each([
                ["granted", grants, 1],
                ["denied", denials, 0],
            ])("reports no error when the prompt is then %s, and stops any stream", async (_, answers, stopCount) => {
                const inputs = make();
                const setup = turnOn(inputs, 2);
                turnOn(inputs, undefined);
                answers.forEach((answer) => answer());
                await setup;

                expect(stops[0]).toHaveBeenCalledTimes(stopCount);
                expect(notices).toEqual([]);
                expect(microphone).not.toContainEqual(expect.arrayContaining([MicrophoneState.failed]));
            });

            it("starts afresh when turned back on before the first prompt is answered", async () => {
                const inputs = make();
                const firstSetup = turnOn(inputs, 2);
                turnOn(inputs, undefined);
                const secondSetup = turnOn(inputs, 3);
                grants.forEach((grant) => grant());
                await Promise.all([firstSetup, secondSetup]);

                expect(stops).toHaveLength(2);
                expect(stops[0]).toHaveBeenCalledOnce();
                expect(stops[1]).not.toHaveBeenCalled();
                expect(channels[3]).toBe(inputs.microphoneInput);
                expect(state()).toBe(MicrophoneState.connected);
                expect(notices).toEqual([]);
            });
        });
    });

    describe("a microphone whose channel was turned off", () => {
        it("never asks for microphone access", async () => {
            const inputs = make();
            const initialise = vi.spyOn(inputs.microphoneInput, "initialise");
            await inputs.setupMicrophone();
            expect(initialise).not.toHaveBeenCalled();
        });
    });

    describe("a machine with no ADC", () => {
        it.each([2, 5])(
            "takes neither the mouse joystick nor microphone channel %i, and says nothing that would turn either off",
            async (channel) => {
                deps.processor.model.hasAdc = false;
                const inputs = make();
                const initialise = vi.spyOn(inputs.microphoneInput, "initialise");
                inputs.updateAdcSources(true, channel);
                await inputs.setupMicrophone();
                expect(initialise).not.toHaveBeenCalled();
                expect(inputs.mouseJoystickSource.isEnabled()).toBe(false);
                expect({ microphone, notices }).toEqual({ microphone: [], notices: [] });
            },
        );
    });

    describe("a microphone that cannot start", () => {
        it("says why, in a notice and as its failure, where the browser has no Web Audio", async () => {
            vi.spyOn(console, "error").mockImplementation(() => {});
            vi.spyOn(console, "log").mockImplementation(() => {});
            vi.stubGlobal("AudioContext", undefined);
            vi.stubGlobal("webkitAudioContext", undefined);
            const inputs = make();
            inputs.updateAdcSources(false, 2);
            await inputs.setupMicrophone();
            expect(notices).toEqual([
                expect.stringMatching(/^WebAudio is not available.*The microphone channel has been turned off\.$/),
            ]);
            expect(microphone.at(-1)).toEqual([
                MicrophoneState.failed,
                expect.stringMatching(/^WebAudio is not available/),
            ]);
        });

        it("reports the failure and gives its channel back to the gamepad", async () => {
            const inputs = make();
            inputs.updateAdcSources(false, 2);
            vi.spyOn(inputs.microphoneInput, "initialise").mockResolvedValue(false);
            vi.spyOn(inputs.microphoneInput, "getErrorMessage").mockReturnValue("denied");
            await inputs.setupMicrophone();
            expect(microphone).toEqual([MicrophoneState.requesting, [MicrophoneState.failed, "denied"]]);
            expect(channels[2]).toBe(inputs.gamepadSource);
        });
    });
});
