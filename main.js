// The websim object is globally available and does not need to be imported.

const promptInput = document.getElementById('prompt-input');
const generateBtn = document.getElementById('generate-btn');
const loader = document.getElementById('loader');
const canvas = document.getElementById('phone-canvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });

let timeInterval = null;
let originalImageWithBlackScreen = null; // To store the phone image with the black screen

generateBtn.addEventListener('click', generatePhone);
promptInput.addEventListener('keyup', (e) => {
    if (e.key === 'Enter') {
        generatePhone();
    }
});

function setLoading(isLoading) {
    generateBtn.disabled = isLoading;
    promptInput.disabled = isLoading;
    if (isLoading) {
        loader.classList.remove('hidden');
    } else {
        loader.classList.add('hidden');
    }
}

async function generatePhone() {
    const userPrompt = promptInput.value.trim();
    if (!userPrompt) {
        alert('Please enter a description for the phone.');
        return;
    }

    if (timeInterval) {
        clearInterval(timeInterval);
        timeInterval = null;
    }

    setLoading(true);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    originalImageWithBlackScreen = null;

    // A specific, vibrant pink is used to make detection easier and more reliable.
    const fullPrompt = `A perfectly centered, front-facing close-up of ${userPrompt}, smartphone, minimalist design. The phone has a completely flat screen with a uniform solid bright fuchsia pink (#FF00FF) color. The screen has clean, sharp edges with no reflections or glare. The entire phone is on a transparent background, with professional studio lighting, photorealistic.`;

    try {
        const result = await websim.imageGen({
            prompt: fullPrompt,
            transparent: true,
            width: 512,
            height: 768,
            aspect_ratio: "2:3"
        });
        processImage(result.url);
    } catch (error) {
        console.error('Error generating image:', error);
        alert('Failed to generate image. Please try again.');
        setLoading(false);
    }
}

function processImage(imageUrl) {
    const img = new Image();
    img.crossOrigin = "Anonymous"; // Required for loading images from other domains into canvas
    img.onload = () => {
        canvas.width = img.width;
        canvas.height = img.height;
        ctx.drawImage(img, 0, 0);

        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const data = imageData.data;
        
        // Keep a copy of the original image data for the edge cleanup pass
        const originalImageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const originalData = originalImageData.data;

        // Get the color of the center pixel as the target "pink"
        const centerX = Math.floor(canvas.width / 2);
        const centerY = Math.floor(canvas.height / 2);
        const centerIndex = (centerY * canvas.width + centerX) * 4;
        const targetColor = {
            r: data[centerIndex],
            g: data[centerIndex + 1],
            b: data[centerIndex + 2]
        };

        const colorThreshold = 80; // How similar colors can be to be replaced
        let screenBounds = { minX: canvas.width, minY: canvas.height, maxX: 0, maxY: 0 };
        let foundScreen = false;

        // Use a Flood Fill algorithm to find the contiguous screen area
        const queue = [[centerX, centerY]];
        const visited = new Uint8Array(canvas.width * canvas.height);
        const startIndex = centerY * canvas.width + centerX;
        visited[startIndex] = 1;

        while (queue.length > 0) {
            const [x, y] = queue.shift();
            const index = (y * canvas.width + x) * 4;

            const currentColor = { r: data[index], g: data[index + 1], b: data[index + 2] };

            if (colorDistance(currentColor, targetColor) < colorThreshold) {
                // Replace with black
                data[index] = 0;
                data[index + 1] = 0;
                data[index + 2] = 0;
                // Keep original alpha

                // Update screen bounding box
                screenBounds.minX = Math.min(screenBounds.minX, x);
                screenBounds.minY = Math.min(screenBounds.minY, y);
                screenBounds.maxX = Math.max(screenBounds.maxX, x);
                screenBounds.maxY = Math.max(screenBounds.maxY, y);
                foundScreen = true;

                // Add neighbors to the queue
                const neighbors = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]];
                for (const [nx, ny] of neighbors) {
                    if (nx >= 0 && nx < canvas.width && ny >= 0 && ny < canvas.height) {
                        const neighborIndex = ny * canvas.width + nx;
                        if (visited[neighborIndex] === 0) {
                            visited[neighborIndex] = 1;
                            queue.push([nx, ny]);
                        }
                    }
                }
            }
        }
        
        // Second pass: Clean up edges around the detected screen for anti-aliasing artifacts
        if (foundScreen) {
            const border = 3; // Increased border for better edge cleanup
            const startX = Math.max(0, screenBounds.minX - border);
            const endX = Math.min(canvas.width, screenBounds.maxX + border + 1);
            const startY = Math.max(0, screenBounds.minY - border);
            const endY = Math.min(canvas.height, screenBounds.maxY + border + 1);

            for (let y = startY; y < endY; y++) {
                for (let x = startX; x < endX; x++) {
                    const i = (y * canvas.width + x) * 4;
                    // Check original image data for pinkish colors
                    const currentColor = { r: originalData[i], g: originalData[i+1], b: originalData[i+2] };
                    if (colorDistance(currentColor, targetColor) < colorThreshold + 20) { // Slightly more lenient threshold for edges
                        // If found, make it black in the modified data
                        data[i] = 0;
                        data[i+1] = 0;
                        data[i+2] = 0;
                    }
                }
            }
        }

        ctx.putImageData(imageData, 0, 0);

        // Store this canvas state to redraw from
        originalImageWithBlackScreen = new Image();
        originalImageWithBlackScreen.src = canvas.toDataURL();
        originalImageWithBlackScreen.onload = () => {
            if (foundScreen) {
                startClock(screenBounds);
            }
        };

        setLoading(false);
    };
    img.onerror = () => {
        alert('Failed to load the generated image.');
        setLoading(false);
    };
    img.src = imageUrl;
}

function colorDistance(c1, c2) {
    const rmean = (c1.r + c2.r) / 2;
    const r = c1.r - c2.r;
    const g = c1.g - c2.g;
    const b = c1.b - c2.b;
    return Math.sqrt((((512 + rmean) * r * r) >> 8) + 4 * g * g + (((767 - rmean) * b * b) >> 8));
}

function startClock(bounds) {
    if (timeInterval) {
        clearInterval(timeInterval);
    }

    const drawTime = () => {
        if (!originalImageWithBlackScreen || !originalImageWithBlackScreen.complete) return;

        // Redraw the base image to clear old time
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(originalImageWithBlackScreen, 0, 0);

        const now = new Date();
        const timeString = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

        const screenWidth = bounds.maxX - bounds.minX;
        const centerX = bounds.minX + screenWidth / 2;
        const centerY = bounds.minY + (bounds.maxY - bounds.minY) / 2;

        ctx.fillStyle = 'white';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // Dynamically adjust font size based on screen width
        const fontSize = Math.max(12, Math.floor(screenWidth / 8));
        ctx.font = `bold ${fontSize}px sans-serif`;

        ctx.fillText(timeString, centerX, centerY);
    };

    drawTime(); // Initial draw
    timeInterval = setInterval(drawTime, 1000);
}