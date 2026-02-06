const originalImage = document.getElementById("original-image");

const canvas = document.querySelector("canvas");

// Animation state
let isAnimating = false;
let rotationAngle = 0;
let rotationSpeed = 0.05; // radians per frame
let animationFrameId = null;

// small helper to report render time to the page
function reportRenderTime(ms) {
  const el = document.getElementById('render-time');
  if (!el) return;
  if (ms == null || isNaN(ms)) {
    el.textContent = '—';
  } else {
    el.textContent = ms.toFixed(2) + ' ms';
  }
}

const filters = {
  "Identity": [
    0, 0, 0,
    0, 1, 0,
    0, 0, 0
  ],
  "Box Blur": [0.111, 0.111, 0.111, 0.111, 0.111, 0.111, 0.111, 0.111, 0.111],
  "Gaussian Blur": [
    0.0625,
    0.125,
    0.0625,
    0.125,
    0.25,
    0.125,
    0.0625,
    0.125,
    0.0625
  ],
  "helios3": [
    0.25, 0, 0,
    0.5, 0, 0,
    0.25, 0, 0
  ],
  "helios4": [
    0.125, 0, 0, 0.125,
    0.25, 0, 0, 0.125,
    0.125, 0, 0, 0.125,
    0.125, 0, 0, 0.125
  ],
  "helios5": [
    0.08, 0, 0, 0., 0.08,
    0.16, 0, 0, 0., 0.08,
    0.08, 0, 0.3, 0., 0.08,
    0.08, 0, 0, 0., 0.08,
    0.08, 0, 0, 0.08, 0.08
  ],"cross5": [
    0, 0, 1, 0., 0.08,
    0, 0, 1, 0., 0.08,
    1, 1, 1, 1.,1,
    0, 0, 1, 0., 0.08,
    0, 0, 1, 0.08, 0.08
  ]
};

// RGB kernels store {r: [...], g: [...], b: [...]}
const rgbFilters = {};

// Function to scale up a kernel by repeating each element
function scaleKernel(kernel, factor) {
  const size = Math.sqrt(kernel.length);
  const newSize = size * factor;
  const scaled = new Array(newSize * newSize).fill(0);
  
  for (let i = 0; i < size; i++) {
    for (let j = 0; j < size; j++) {
      const value = kernel[i * size + j];
      // Repeat each element factor x factor times
      for (let di = 0; di < factor; di++) {
        for (let dj = 0; dj < factor; dj++) {
          const newI = i * factor + di;
          const newJ = j * factor + dj;
          scaled[newI * newSize + newJ] = value;
        }
      }
    }
  }
  
  return scaled;
}

// Scale up cross5 by factor of 4
filters["cross20"] = scaleKernel(filters["cross5"], 4);

// Function to normalize a kernel so it sums to 1.0
function normalizeKernel(kernel) {
  const sum = kernel.reduce((a, b) => a + b, 0);
  
  // If sum is zero or very close to zero, return original kernel
  // (for edge detection filters that are meant to sum to 0)
  if (Math.abs(sum) < 0.0001) {
    return kernel;
  }
  
  // Normalize by dividing each value by the sum
  return kernel.map(value => value / sum);
}

// Function to rotate a kernel by a given angle (in radians)
function rotateKernel(kernel, angle) {
  const size = Math.sqrt(kernel.length);
  const center = (size - 1) / 2;
  
  // Create output kernel
  const rotated = new Array(kernel.length).fill(0);
  
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  
  // For each position in the output kernel
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Translate to center
      const dx = x - center;
      const dy = y - center;
      
      // Rotate backwards (to sample from source)
      const srcX = dx * cos + dy * sin + center;
      const srcY = -dx * sin + dy * cos + center;
      
      // Bilinear interpolation
      const x0 = Math.floor(srcX);
      const x1 = Math.ceil(srcX);
      const y0 = Math.floor(srcY);
      const y1 = Math.ceil(srcY);
      
      const fx = srcX - x0;
      const fy = srcY - y0;
      
      let value = 0;
      
      // Sample with bounds checking
      if (x0 >= 0 && x0 < size && y0 >= 0 && y0 < size) {
        value += kernel[y0 * size + x0] * (1 - fx) * (1 - fy);
      }
      if (x1 >= 0 && x1 < size && y0 >= 0 && y0 < size) {
        value += kernel[y0 * size + x1] * fx * (1 - fy);
      }
      if (x0 >= 0 && x0 < size && y1 >= 0 && y1 < size) {
        value += kernel[y1 * size + x0] * (1 - fx) * fy;
      }
      if (x1 >= 0 && x1 < size && y1 >= 0 && y1 < size) {
        value += kernel[y1 * size + x1] * fx * fy;
      }
      
      rotated[y * size + x] = value;
    }
  }
  
  return rotated;
}

// Rotate RGB kernel
function rotateRGBKernel(rgbKernel, angle) {
  return {
    r: rotateKernel(rgbKernel.r, angle),
    g: rotateKernel(rgbKernel.g, angle),
    b: rotateKernel(rgbKernel.b, angle)
  };
}

for (const filterName in filters) {
  filters[filterName] = normalizeKernel(filters[filterName]);
}

// Function to visualize the kernel as a grayscale or RGB image
function visualizeKernel(kernel, filterName, rgbKernel = null) {
  const isRGB = rgbKernel !== null;
  const kernelSize = isRGB ? Math.sqrt(rgbKernel.r.length) : Math.sqrt(kernel.length);
  const kernelCanvas = document.getElementById('kernel-canvas');
  const ctx = kernelCanvas.getContext('2d');
  
  const kernelSizeSpan = document.getElementById('kernel-size');
  const kernelSumSpan = document.getElementById('kernel-sum');
  const kernelMinSpan = document.getElementById('kernel-min');
  const kernelMaxSpan = document.getElementById('kernel-max');
  
  // Set canvas size (scale up for visibility)
  const pixelSize = Math.max(10, Math.floor(200 / kernelSize));
  kernelCanvas.width = kernelSize * pixelSize;
  kernelCanvas.height = kernelSize * pixelSize;
  
  if (isRGB) {
    // RGB visualization
    const rMin = Math.min(...rgbKernel.r);
    const rMax = Math.max(...rgbKernel.r);
    const gMin = Math.min(...rgbKernel.g);
    const gMax = Math.max(...rgbKernel.g);
    const bMin = Math.min(...rgbKernel.b);
    const bMax = Math.max(...rgbKernel.b);
    
    // Find global min/max across all channels for consistent scaling
    const globalMin = Math.min(rMin, gMin, bMin);
    const globalMax = Math.max(rMax, gMax, bMax);
    const globalRange = globalMax - globalMin || 1;
    
    const rSum = rgbKernel.r.reduce((a, b) => a + b, 0);
    const gSum = rgbKernel.g.reduce((a, b) => a + b, 0);
    const bSum = rgbKernel.b.reduce((a, b) => a + b, 0);
    
    // Draw each pixel with RGB values using global scaling
    for (let i = 0; i < kernelSize; i++) {
      for (let j = 0; j < kernelSize; j++) {
        const idx = i * kernelSize + j;
        
        // Scale all channels with the same range to preserve color relationships
        const r = Math.floor(((rgbKernel.r[idx] - globalMin) / globalRange) * 255);
        const g = Math.floor(((rgbKernel.g[idx] - globalMin) / globalRange) * 255);
        const b = Math.floor(((rgbKernel.b[idx] - globalMin) / globalRange) * 255);
        
        ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
        ctx.fillRect(j * pixelSize, i * pixelSize, pixelSize, pixelSize);
      }
    }
    
    // Update info
    kernelSizeSpan.textContent = `${kernelSize}×${kernelSize} (RGB)`;
    kernelSumSpan.textContent = `R:${rSum.toFixed(3)} G:${gSum.toFixed(3)} B:${bSum.toFixed(3)}`;
    kernelMinSpan.textContent = `R:${rMin.toFixed(3)} G:${gMin.toFixed(3)} B:${bMin.toFixed(3)}`;
    kernelMaxSpan.textContent = `R:${rMax.toFixed(3)} G:${gMax.toFixed(3)} B:${bMax.toFixed(3)}`;
  } else {
    // Grayscale visualization (original code)
    const minVal = Math.min(...kernel);
    const maxVal = Math.max(...kernel);
    const range = maxVal - minVal;
    const sum = kernel.reduce((a, b) => a + b, 0);
    
    for (let i = 0; i < kernelSize; i++) {
      for (let j = 0; j < kernelSize; j++) {
        const value = kernel[i * kernelSize + j];
        
        let gray;
        if (range > 0) {
          gray = Math.floor(((value - minVal) / range) * 255);
        } else {
          gray = 128;
        }
        
        ctx.fillStyle = `rgb(${gray}, ${gray}, ${gray})`;
        ctx.fillRect(j * pixelSize, i * pixelSize, pixelSize, pixelSize);
      }
    }
    
    kernelSizeSpan.textContent = `${kernelSize}×${kernelSize}`;
    kernelSumSpan.textContent = sum.toFixed(4);
    kernelMinSpan.textContent = minVal.toFixed(3);
    kernelMaxSpan.textContent = maxVal.toFixed(3);
  }
}


// initializing the filter select HTML element
const select = document.querySelector("#filters");

// Initialize variables here after filters are set up
let currentSelection = "cross20";
let baseKernel = null;
let baseRGBKernel = null;
let isRGBMode = false;

for (const filter in filters) {
  var option = document.createElement("option");
  option.value = filter;

  if (filter === currentSelection) {
    option.selected = true;
  }

  option.appendChild(document.createTextNode(filter));
  select.appendChild(option);
}

// Add RGB filters to select
for (const filter in rgbFilters) {
  var option = document.createElement("option");
  option.value = filter;
  option.appendChild(document.createTextNode(filter + " [RGB]"));
  select.appendChild(option);
}

// calling the filterImage function on change
select.onchange = function () {
  currentSelection = this.options[this.selectedIndex].value;
  
  if (rgbFilters[currentSelection]) {
    // RGB filter
    isRGBMode = true;
    baseRGBKernel = rgbFilters[currentSelection];
    const rotatedRGB = rotateRGBKernel(baseRGBKernel, rotationAngle);
    filterImageRGB(canvas, originalImage, rotatedRGB);
    visualizeKernel(null, currentSelection, rotatedRGB);
  } else {
    // Grayscale filter
    isRGBMode = false;
    baseKernel = filters[currentSelection];
    const kernel = rotateKernel(baseKernel, rotationAngle);
    filterImage(canvas, originalImage, kernel);
    visualizeKernel(kernel, currentSelection);
  }
};

// Store WebGL context and program for animation
let glContext = null;
let currentProgram = null;
let currentTexture = null;

function filterImage(canvas, originalImage, kernel) {
  // show immediate feedback
  const renderEl = document.getElementById('render-time');
  if (renderEl) renderEl.textContent = 'Rendering...';

  // Set canvas size to match the image's actual pixel dimensions
  canvas.width = originalImage.naturalWidth;
  canvas.height = originalImage.naturalHeight;

  // assuming the kernel is a square matrix
  const kernelSize = Math.sqrt(kernel.length);
  const gl = canvas.getContext("webgl");

  if (!gl) {
    console.error('Unable to get WebGL context');
    reportRenderTime(null);
    return;
  }

  gl.viewport(0, 0, canvas.width, canvas.height);

  // Store context for animation
  glContext = gl;

  const vertexShaderSource = `
    attribute vec2 a_position;
    varying vec2 v_texCoord;
    
    void main() {
      gl_Position = vec4(a_position, 0.0, 1.0);
      v_texCoord = (a_position + 1.0) / 2.0;
      v_texCoord.y = 1.0 - v_texCoord.y;
    }
  `;

  const fragmentShaderSource = `
    precision mediump float;

    uniform sampler2D u_image;
    uniform sampler2D u_kernelTexture;
    uniform int u_kernelSize;
    uniform vec2 u_imageSize;
    uniform float u_kernelScale;

    varying vec2 v_texCoord;

    void main() {
      vec2 onePixel = vec2(1.0) / u_imageSize;
      vec4 colorSum = vec4(0.0);

      int halfSize = u_kernelSize / 2;
      float kernelSizeFloat = float(u_kernelSize);

      for (int i = 0; i < 50; i++) {
        if (i >= u_kernelSize) break;
        for (int j = 0; j < 50; j++) {
          if (j >= u_kernelSize) break;

          vec2 offset = vec2(float(j - halfSize), float(i - halfSize)) * onePixel;
          vec4 neighbor = texture2D(u_image, v_texCoord + offset);

          vec2 kernelCoord = (vec2(float(j), float(i)) + 0.5) / kernelSizeFloat;
          float weight = texture2D(u_kernelTexture, kernelCoord).r * u_kernelScale;
          colorSum += neighbor * weight;
        }
      }

      gl_FragColor = colorSum;
    }
  `;

  const vertexShader = compileShader(gl, gl.VERTEX_SHADER, vertexShaderSource);
  const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, fragmentShaderSource);

  const program = createProgram(gl, vertexShader, fragmentShader);
  
  if (!program) {
    console.error('Failed to create WebGL program');
    reportRenderTime(null);
    return;
  }
  
  // Store program for animation
  currentProgram = program;

  gl.useProgram(program);

  // Encode kernel into texture (weight in red channel)
  const maxVal = Math.max(...kernel.map(Math.abs), 1e-6);
  const kernelTextureData = new Uint8Array(kernelSize * kernelSize * 4);
  for (let i = 0; i < kernelSize; i++) {
    for (let j = 0; j < kernelSize; j++) {
      const idx = (i * kernelSize + j) * 4;
      kernelTextureData[idx + 0] = Math.round((kernel[i * kernelSize + j] / maxVal) * 255);
      kernelTextureData[idx + 1] = 0;
      kernelTextureData[idx + 2] = 0;
      kernelTextureData[idx + 3] = 255;
    }
  }

  const kernelTexture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, kernelTexture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, kernelSize, kernelSize, 0, gl.RGBA, gl.UNSIGNED_BYTE, kernelTextureData);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

  // Get attribute and uniform locations
  const positionAttributeLocation = gl.getAttribLocation(program, 'a_position');
  const kernelTextureLocation = gl.getUniformLocation(program, 'u_kernelTexture');
  const kernelSizeLocation = gl.getUniformLocation(program, 'u_kernelSize');
  const imageSizeLocation = gl.getUniformLocation(program, 'u_imageSize');
  const kernelScaleLocation = gl.getUniformLocation(program, 'u_kernelScale');

  // Create position buffer (full screen quad)
  const positionBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([
      -1, -1,
       1, -1,
      -1,  1,
      -1,  1,
       1, -1,
       1,  1,
    ]),
    gl.STATIC_DRAW
  );

  gl.enableVertexAttribArray(positionAttributeLocation);
  gl.vertexAttribPointer(positionAttributeLocation, 2, gl.FLOAT, false, 0, 0);

  // Set uniforms
  gl.uniform1i(kernelTextureLocation, 1);
  gl.uniform1i(kernelSizeLocation, kernelSize);
  gl.uniform2f(imageSizeLocation, canvas.width, canvas.height);
  gl.uniform1f(kernelScaleLocation, maxVal);

  // Upload originalImage directly — it's already loaded and CORS-enabled
  const startTime = performance.now();

  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);

  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    originalImage
  );

  currentTexture = texture;

  gl.drawArrays(gl.TRIANGLES, 0, 6);
  reportRenderTime(performance.now() - startTime);
}

// New function for RGB kernel filtering
function filterImageRGB(canvas, originalImage, rgbKernel) {
  const renderEl = document.getElementById('render-time');
  if (renderEl) renderEl.textContent = 'Rendering...';

  canvas.width = originalImage.naturalWidth;
  canvas.height = originalImage.naturalHeight;

  const kernelSize = Math.sqrt(rgbKernel.r.length);
  const gl = canvas.getContext("webgl");

  if (!gl) {
    console.error('Unable to get WebGL context');
    reportRenderTime(null);
    return;
  }

  gl.viewport(0, 0, canvas.width, canvas.height);

  glContext = gl;

  const vertexShaderSource = `
    attribute vec2 a_position;
    varying vec2 v_texCoord;
    
    void main() {
      gl_Position = vec4(a_position, 0.0, 1.0);
      v_texCoord = (a_position + 1.0) / 2.0;
      v_texCoord.y = 1.0 - v_texCoord.y;
    }
  `;

  const fragmentShaderSource = `
    precision mediump float;
    
    uniform sampler2D u_image;
    uniform sampler2D u_kernelTexture;  // RGB kernel stored as texture
    uniform int u_kernelSize;
    uniform vec2 u_imageSize;
    uniform float u_kernelScale;  // Scale factor to denormalize kernel values
    
    varying vec2 v_texCoord;
    
    void main() {
      vec2 onePixel = vec2(1.0) / u_imageSize;
      vec3 colorSum = vec3(0.0);
      
      int halfSize = u_kernelSize / 2;
      float kernelSizeFloat = float(u_kernelSize);
      
      for (int i = 0; i < 50; i++) {
        if (i >= u_kernelSize) break;
        for (int j = 0; j < 50; j++) {
          if (j >= u_kernelSize) break;
          
          vec2 offset = vec2(float(j - halfSize), float(i - halfSize)) * onePixel;
          vec4 neighbor = texture2D(u_image, v_texCoord + offset);
          
          // Read kernel weights from texture
          vec2 kernelCoord = (vec2(float(j), float(i)) + 0.5) / kernelSizeFloat;
          vec3 weightsNormalized = texture2D(u_kernelTexture, kernelCoord).rgb;
          
          vec3 weights = weightsNormalized * u_kernelScale;
          
          colorSum.r += neighbor.r * weights.r;
          colorSum.g += neighbor.g * weights.g;
          colorSum.b += neighbor.b * weights.b;
        }
      }
      
      gl_FragColor = vec4(colorSum, 1.0);
    }
  `;

  const vertexShader = compileShader(gl, gl.VERTEX_SHADER, vertexShaderSource);
  const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, fragmentShaderSource);

  const program = createProgram(gl, vertexShader, fragmentShader);
  
  if (!program) {
    console.error('Failed to create WebGL program for RGB filter');
    reportRenderTime(null);
    return;
  }
  
  currentProgram = program;

  gl.useProgram(program);

  // Create kernel texture instead of using uniform arrays
  // Store RGB kernel as RGB channels in a texture
  const kernelTexture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1); // Use texture unit 1 for kernel
  gl.bindTexture(gl.TEXTURE_2D, kernelTexture);
  
  // Find the maximum absolute value across all channels to scale properly
  const maxR = Math.max(...rgbKernel.r.map(Math.abs));
  const maxG = Math.max(...rgbKernel.g.map(Math.abs));
  const maxB = Math.max(...rgbKernel.b.map(Math.abs));
  const maxAbsValue = Math.max(maxR, maxG, maxB, 1e-6);
  
  // Prepare kernel data as RGBA (R, G, B channels for weights, A unused)
  const kernelTextureData = new Uint8Array(kernelSize * kernelSize * 4);
  for (let i = 0; i < kernelSize; i++) {
    for (let j = 0; j < kernelSize; j++) {
      const idx = (i * kernelSize + j) * 4;
      const srcIdx = i * kernelSize + j;
      kernelTextureData[idx + 0] = Math.round((rgbKernel.r[srcIdx] / maxAbsValue) * 255);
      kernelTextureData[idx + 1] = Math.round((rgbKernel.g[srcIdx] / maxAbsValue) * 255);
      kernelTextureData[idx + 2] = Math.round((rgbKernel.b[srcIdx] / maxAbsValue) * 255);
      kernelTextureData[idx + 3] = 255; // Alpha unused
    }
  }
  
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, kernelSize, kernelSize, 0, gl.RGBA, gl.UNSIGNED_BYTE, kernelTextureData);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

  // Get locations
  const positionAttributeLocation = gl.getAttribLocation(program, 'a_position');
  const kernelTextureLocation = gl.getUniformLocation(program, 'u_kernelTexture');
  const kernelSizeLocation = gl.getUniformLocation(program, 'u_kernelSize');
  const imageSizeLocation = gl.getUniformLocation(program, 'u_imageSize');
  const kernelScaleLocation = gl.getUniformLocation(program, 'u_kernelScale');

  // Create position buffer
  const positionBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([
      -1, -1,
       1, -1,
      -1,  1,
      -1,  1,
       1, -1,
       1,  1,
    ]),
    gl.STATIC_DRAW
  );

  gl.enableVertexAttribArray(positionAttributeLocation);
  gl.vertexAttribPointer(positionAttributeLocation, 2, gl.FLOAT, false, 0, 0);

  // Set uniforms
  gl.uniform1i(kernelTextureLocation, 1); // Texture unit 1
  gl.uniform1i(kernelSizeLocation, kernelSize);
  gl.uniform2f(imageSizeLocation, canvas.width, canvas.height);
  gl.uniform1f(kernelScaleLocation, maxAbsValue);

  // Upload originalImage directly on unit 0 — already loaded and CORS-enabled
  const startTime = performance.now();

  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);

  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    originalImage
  );

  currentTexture = texture;

  gl.drawArrays(gl.TRIANGLES, 0, 6);
  reportRenderTime(performance.now() - startTime);
}

// Animation loop
function animate() {
  if (!isAnimating || !glContext || !currentProgram) {
    return;
  }

  // Update rotation angle
  rotationAngle += rotationSpeed;
  
  // Update angle display
  const angleDisplay = document.getElementById('rotation-angle');
  if (angleDisplay) {
    const degrees = ((rotationAngle * 180 / Math.PI) % 360).toFixed(1);
    angleDisplay.textContent = `${degrees}°`;
  }

  const startTime = performance.now();

  if (isRGBMode && baseRGBKernel) {
    // RGB mode animation
    const rotatedRGB = rotateRGBKernel(baseRGBKernel, rotationAngle);
    const kernelSize = Math.sqrt(rotatedRGB.r.length);
    
    // Find max for scaling
    const maxR = Math.max(...rotatedRGB.r.map(Math.abs));
    const maxG = Math.max(...rotatedRGB.g.map(Math.abs));
    const maxB = Math.max(...rotatedRGB.b.map(Math.abs));
    const maxAbsValue = Math.max(maxR, maxG, maxB, 1e-6);
    
    // Create kernel texture data
    const kernelTextureData = new Uint8Array(kernelSize * kernelSize * 4);
    for (let i = 0; i < kernelSize; i++) {
      for (let j = 0; j < kernelSize; j++) {
        const idx = (i * kernelSize + j) * 4;
        const srcIdx = i * kernelSize + j;
        kernelTextureData[idx + 0] = Math.round((rotatedRGB.r[srcIdx] / maxAbsValue) * 255);
        kernelTextureData[idx + 1] = Math.round((rotatedRGB.g[srcIdx] / maxAbsValue) * 255);
        kernelTextureData[idx + 2] = Math.round((rotatedRGB.b[srcIdx] / maxAbsValue) * 255);
        kernelTextureData[idx + 3] = 255;
      }
    }

    const gl = glContext;
    gl.useProgram(currentProgram);
    
    // Update kernel texture and scale
    gl.activeTexture(gl.TEXTURE1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, kernelSize, kernelSize, 0, gl.RGBA, gl.UNSIGNED_BYTE, kernelTextureData);
    
    const kernelScaleLocation = gl.getUniformLocation(currentProgram, 'u_kernelScale');
    gl.uniform1f(kernelScaleLocation, maxAbsValue);
    
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    
    visualizeKernel(null, currentSelection, rotatedRGB);
  } else {
    // Grayscale mode animation
    const rotatedKernel = rotateKernel(baseKernel, rotationAngle);
    const kernelSize = Math.sqrt(rotatedKernel.length);
    
    const maxVal = Math.max(...rotatedKernel.map(Math.abs), 1e-6);
    const kernelTextureData = new Uint8Array(kernelSize * kernelSize * 4);
    for (let i = 0; i < kernelSize; i++) {
      for (let j = 0; j < kernelSize; j++) {
        const idx = (i * kernelSize + j) * 4;
        kernelTextureData[idx + 0] = Math.round((rotatedKernel[i * kernelSize + j] / maxVal) * 255);
        kernelTextureData[idx + 1] = 0;
        kernelTextureData[idx + 2] = 0;
        kernelTextureData[idx + 3] = 255;
      }
    }

    const gl = glContext;
    gl.useProgram(currentProgram);

    gl.activeTexture(gl.TEXTURE1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, kernelSize, kernelSize, 0, gl.RGBA, gl.UNSIGNED_BYTE, kernelTextureData);

    const kernelScaleLocation = gl.getUniformLocation(currentProgram, 'u_kernelScale');
    gl.uniform1f(kernelScaleLocation, maxVal);
    
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    
    visualizeKernel(rotatedKernel, currentSelection);
  }

  reportRenderTime(performance.now() - startTime);

  // Continue animation
  animationFrameId = requestAnimationFrame(animate);
}

// Animation controls
document.getElementById('start-rotation').addEventListener('click', function() {
  if (!isAnimating) {
    isAnimating = true;
    this.textContent = 'Pause';
    animate();
  } else {
    isAnimating = false;
    this.textContent = 'Play';
    if (animationFrameId) {
      cancelAnimationFrame(animationFrameId);
    }
  }
});

document.getElementById('reset-rotation').addEventListener('click', function() {
  rotationAngle = 0;
  const angleDisplay = document.getElementById('rotation-angle');
  if (angleDisplay) {
    angleDisplay.textContent = '0°';
  }
  
  if (isRGBMode && baseRGBKernel) {
    const rotatedRGB = rotateRGBKernel(baseRGBKernel, 0);
    filterImageRGB(canvas, originalImage, rotatedRGB);
    visualizeKernel(null, currentSelection, rotatedRGB);
  } else {
    const kernel = rotateKernel(baseKernel, 0);
    filterImage(canvas, originalImage, kernel);
    visualizeKernel(kernel, currentSelection);
  }
});

document.getElementById('rotation-speed').addEventListener('input', function() {
  rotationSpeed = parseFloat(this.value);
  document.getElementById('speed-value').textContent = this.value;
});

function compileShader(gl, type, shaderSource) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, shaderSource);
  gl.compileShader(shader);

  const outcome = gl.getShaderParameter(shader, gl.COMPILE_STATUS);
  if (outcome === false) {
    const shaderType = type === gl.VERTEX_SHADER ? 'VERTEX' : 'FRAGMENT';
    console.error(`${shaderType} shader compilation failed:`);
    console.error(gl.getShaderInfoLog(shader));

    gl.deleteShader(shader);
    return null;
  }

  return shader;
}

function createProgram(gl, vertexShader, fragmentShader) {
  if (!vertexShader || !fragmentShader) {
    console.error('Cannot create program: shader compilation failed');
    return null;
  }

  const program = gl.createProgram();
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);

  const outcome = gl.getProgramParameter(program, gl.LINK_STATUS);
  if (outcome === false) {
    console.error('Program linking failed:');
    console.error(gl.getProgramInfoLog(program));

    gl.deleteProgram(program);
    return null;
  }

  return program;
}

// Handle kernel size slider
const kernelSizeSlider = document.getElementById('kernel-size-slider');
const kernelSizeValue = document.getElementById('kernel-size-value');

kernelSizeSlider.addEventListener('input', function() {
  const size = this.value;
  kernelSizeValue.textContent = `${size}×${size}`;
});

// Handle kernel image upload - NOW WITH RGB SUPPORT
const kernelUpload = document.getElementById('kernel-upload');
const uploadStatus = document.getElementById('upload-status');
const rgbModeCheckbox = document.getElementById('rgb-mode-checkbox');

kernelUpload.addEventListener('change', function(e) {
  const file = e.target.files[0];
  if (!file) return;
  
  uploadStatus.textContent = 'Processing...';
  
  const img = new Image();
  img.onload = function() {
    const targetSize = parseInt(kernelSizeSlider.value);
    const useRGB = rgbModeCheckbox && rgbModeCheckbox.checked;
    
    // Create a canvas to read pixel data
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = targetSize;
    tempCanvas.height = targetSize;
    const tempCtx = tempCanvas.getContext('2d');
    
    // Draw and resize image to kernel size
    tempCtx.drawImage(img, 0, 0, targetSize, targetSize);
    
    // Get pixel data
    const imageData = tempCtx.getImageData(0, 0, targetSize, targetSize);
    const pixels = imageData.data;
    
    const customFilterName = `Custom: ${file.name.substring(0, 20)}`;

    // Remove any existing option with same name to avoid duplicates on re-upload
    Array.from(select.options).forEach(opt => {
      if (opt.value === customFilterName) opt.remove();
    });
    delete filters[customFilterName];
    delete rgbFilters[customFilterName];

    if (useRGB) {
      // Create RGB kernels
      const kernelR = [];
      const kernelG = [];
      const kernelB = [];
      
      for (let i = 0; i < pixels.length; i += 4) {
        kernelR.push(pixels[i] / 255);
        kernelG.push(pixels[i + 1] / 255);
        kernelB.push(pixels[i + 2] / 255);
      }
      
      // Normalize each channel
      const normalizedR = normalizeKernel(kernelR);
      const normalizedG = normalizeKernel(kernelG);
      const normalizedB = normalizeKernel(kernelB);
      
      const rgbKernel = {
        r: normalizedR,
        g: normalizedG,
        b: normalizedB
      };
      
      // Add to RGB filters
      rgbFilters[customFilterName] = rgbKernel;
      
      // Add to select dropdown
      const option = document.createElement("option");
      option.value = customFilterName;
      option.textContent = customFilterName + " [RGB]";
      select.appendChild(option);
      
      // Select and apply
      select.value = customFilterName;
      currentSelection = customFilterName;
      isRGBMode = true;
      baseRGBKernel = rgbKernel;
      const rotatedRGB = rotateRGBKernel(baseRGBKernel, rotationAngle);
      filterImageRGB(canvas, originalImage, rotatedRGB);
      visualizeKernel(null, currentSelection, rotatedRGB);
      
      uploadStatus.textContent = `✓ Loaded ${targetSize}×${targetSize} RGB kernel from ${file.name}`;
      uploadStatus.style.color = 'green';
    } else {
      // Convert to grayscale kernel (original behavior)
      const kernel = [];
      for (let i = 0; i < pixels.length; i += 4) {
        const r = pixels[i];
        const g = pixels[i + 1];
        const b = pixels[i + 2];
        const gray = (r + g + b) / 3;
        kernel.push(gray / 255);
      }
      
      const normalizedKernel = normalizeKernel(kernel);
      filters[customFilterName] = normalizedKernel;
      
      const option = document.createElement("option");
      option.value = customFilterName;
      option.textContent = customFilterName;
      select.appendChild(option);
      
      select.value = customFilterName;
      currentSelection = customFilterName;
      isRGBMode = false;
      baseKernel = normalizedKernel;
      const rotatedKernel = rotateKernel(baseKernel, rotationAngle);
      filterImage(canvas, originalImage, rotatedKernel);
      visualizeKernel(rotatedKernel, currentSelection);
      
      uploadStatus.textContent = `✓ Loaded ${targetSize}×${targetSize} kernel from ${file.name}`;
      uploadStatus.style.color = 'green';
    }

    // Reset file input so selecting the same file again triggers 'change'
    kernelUpload.value = '';
  };
  
  img.onerror = function() {
    uploadStatus.textContent = '✗ Error loading image';
    uploadStatus.style.color = 'red';
  };
  
  img.src = URL.createObjectURL(file);
});

// initializing the filtered image
currentSelection = "cross20";
baseKernel = filters[currentSelection];
select.value = "cross20";

// Wait for the original image to load before applying filter
if (originalImage.complete) {
  // Image already loaded
  const initialKernel = rotateKernel(baseKernel, rotationAngle);
  filterImage(canvas, originalImage, initialKernel);
  visualizeKernel(initialKernel, currentSelection);
  
  // Start animation automatically
  isAnimating = true;
  document.getElementById('start-rotation').textContent = 'Pause';
  animate();
} else {
  // Wait for image to load
  originalImage.onload = function() {
    const initialKernel = rotateKernel(baseKernel, rotationAngle);
    filterImage(canvas, originalImage, initialKernel);
    visualizeKernel(initialKernel, currentSelection);
    
    // Start animation automatically
    isAnimating = true;
    document.getElementById('start-rotation').textContent = 'Pause';
    animate();
  };
}
