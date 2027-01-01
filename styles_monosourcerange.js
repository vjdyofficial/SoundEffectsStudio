const sliderSelector = '.monosource_range, .monosource_range_default, .monosource_knob, .volume_mixer_slider, .volume_mixer_slider_horizontal, .volume_mixer_slider_mini';
const initializedSliders = new WeakSet();

const updateBackground = (el) => {
    const minValue = +el.min || 0;
    const maxValue = +el.max || 100;
    const valRange = +el.value;
    const range = maxValue - minValue;
    const percent = range === 0 ? 0 : ((valRange - minValue) / range) * 100;
    const angle = (percent / 100) * 270;
    const anglesph = (percent / 100) * 360;

    if (el.classList.contains("monosource_range") || el.classList.contains("volume_mixer_slider") || el.classList.contains("volume_mixer_slider_horizontal") || el.classList.contains("volume_mixer_slider_mini")) {
        el.style.setProperty('--increment', `${percent}%`);
    } else if (el.classList.contains("monosource_range_default")) {
        el.style.backgroundImage = `linear-gradient(90deg, var(--text) calc(9px + ${percent}% - 9px), var(--backgroundrange-end) calc(${percent}% - 9px))`;
    } else if (el.classList.contains("monosource_knob")) {
        const graphic = document.getElementById(`${el.id}_graphic`);
        if (graphic) {
            graphic.style.setProperty('--degree', el.dataset.sphere === "true" ? `${anglesph}deg` : `${angle}deg`);
        }
    }
};

const initializeSlider = (input) => {
    if (!(input instanceof HTMLInputElement) || initializedSliders.has(input)) return;
    initializedSliders.add(input);

    updateBackground(input);

    input.addEventListener('input', () => updateBackground(input));
    input.addEventListener('change', () => updateBackground(input));

    new MutationObserver(() => updateBackground(input))
        .observe(input, { attributes: true, attributeFilter: ['value', 'class', 'data-sphere'] });

    const nativeDescriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    Object.defineProperty(input, 'value', {
        configurable: true,
        set(val) {
            nativeDescriptor.set.call(this, val);
            updateBackground(this);
        },
        get() {
            return nativeDescriptor.get.call(this);
        }
    });
};

const initializeSliders = (root = document) => {
    if (root.matches?.(sliderSelector)) initializeSlider(root);
    root.querySelectorAll?.(sliderSelector).forEach(initializeSlider);
};

initializeSliders();

new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
        mutation.addedNodes.forEach((node) => {
            if (node.nodeType === Node.ELEMENT_NODE) initializeSliders(node);
        });

        if (mutation.type === 'attributes' && mutation.target.matches(sliderSelector)) {
            initializeSlider(mutation.target);
        }
    });
}).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class']
});
