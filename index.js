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
  ],
  Emboss: [-2, -1, 0, -1, 1, 1, 0, 1, 2]
};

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

// Normalize all filters except those that should sum to 0 (edge detection, emboss)
const normalizedFilters = {};
const noNormalizeList = ["Edge Detection", "Emboss"];

for (const filterName in filters) {
  if (noNormalizeList.includes(filterName)) {
    normalizedFilters[filterName] = filters[filterName];
  } else {
    normalizedFilters[filterName] = normalizeKernel(filters[filterName]);
  }
}

// Replace filters with normalized versions
Object.assign(filters, normalizedFilters);

let currentSelection = "Identity";
let baseKernel = filters[currentSelection]; // Store the unrotated kernel

// Function to visualize the kernel as a grayscale image
function visualizeKernel(kernel, filterName) {
  const kernelSize = Math.sqrt(kernel.length);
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
  
  // Find min and max values for normalization
  const minVal = Math.min(...kernel);
  const maxVal = Math.max(...kernel);
  const range = maxVal - minVal;
  
  // Calculate sum
  const sum = kernel.reduce((a, b) => a + b, 0);
  
  // Draw each pixel
  for (let i = 0; i < kernelSize; i++) {
    for (let j = 0; j < kernelSize; j++) {
      const value = kernel[i * kernelSize + j];
      
      // Normalize to 0-255 range
      let gray;
      if (range > 0) {
        gray = Math.floor(((value - minVal) / range) * 255);
      } else {
        gray = 128; // If all values are the same
      }
      
      ctx.fillStyle = `rgb(${gray}, ${gray}, ${gray})`;
      ctx.fillRect(j * pixelSize, i * pixelSize, pixelSize, pixelSize);
    }
  }
  
  // Update info
  kernelSizeSpan.textContent = `${kernelSize}×${kernelSize}`;
  kernelSumSpan.textContent = sum.toFixed(4);
  kernelMinSpan.textContent = minVal.toFixed(3);
  kernelMaxSpan.textContent = maxVal.toFixed(3);
}


// initializing the filter select HTML element
const select = document.querySelector("#filters");
for (const filter in filters) {
  var option = document.createElement("option");
  option.value = filter;

  if (filter === currentSelection) {
    option.selected = true;
  }

  option.appendChild(document.createTextNode(filter));
  select.appendChild(option);
}

// calling the filterImage function on change
select.onchange = function () {
  currentSelection = this.options[this.selectedIndex].value;
  baseKernel = filters[currentSelection]; // Update base kernel
  const kernel = rotateKernel(baseKernel, rotationAngle);
  filterImage(canvas, originalImage, kernel);
  visualizeKernel(kernel, currentSelection);
};

// Store WebGL context and program for animation
let glContext = null;
let currentProgram = null;
let currentTexture = null;

function filterImage(canvas, originalImage, kernel) {
  // show immediate feedback
  const renderEl = document.getElementById('render-time');
  if (renderEl) renderEl.textContent = 'Rendering...';

  // Set canvas size to match the image
  canvas.width = originalImage.width;
  canvas.height = originalImage.height;

  // assuming the kernel is a square matrix
  const kernelSize = Math.sqrt(kernel.length);

  const gl = canvas.getContext("webgl");
  glContext = gl; // Store for animation

  // Set viewport to match canvas
  gl.viewport(0, 0, canvas.width, canvas.height);

  // clearing the canvas
  gl.clearColor(1, 1, 1, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);

  const vertexShaderSource = `
    attribute vec2 position;
    varying vec2 v_coordinate;

    void main() {
      gl_Position = vec4(position, 0, 1);
      v_coordinate = gl_Position.xy * 0.5 + 0.5;
    }
  `;

  const createFragmentShader = (maxKernelSize = 20) => `
    precision mediump float;
    
    varying vec2 v_coordinate;
    uniform vec2 imageSize;
    uniform sampler2D u_texture;
    uniform float u_kernel[${maxKernelSize * maxKernelSize}];
    uniform int u_kernelSize;
    
    void main() {
      vec2 position = vec2(v_coordinate.x, 1.0 - v_coordinate.y);
      vec2 onePixel = vec2(1, 1) / imageSize;
      vec4 color = vec4(0);
      
      int halfKernel = u_kernelSize / 2;
      
      for(int i = 0; i < ${maxKernelSize}; i++) {
        if(i >= u_kernelSize) break;
        
        for(int j = 0; j < ${maxKernelSize}; j++) {
          if(j >= u_kernelSize) break;
          
          vec2 offset = vec2(float(i) - float(halfKernel), float(j) - float(halfKernel));
          vec2 samplePosition = position + offset * onePixel;
          vec4 sampleColor = texture2D(u_texture, samplePosition);
          
          // Use the expression directly in the array index
          sampleColor *= u_kernel[i * ${maxKernelSize} + j];
          color += sampleColor;
        }
      }
      
      color.a = 1.0;
      gl_FragColor = color;
    }
  `;

  // When setting up your program
  const fragmentShaderSource = createFragmentShader(20); // Max 20x20

  const vertexShader = compileShader(gl, gl.VERTEX_SHADER, vertexShaderSource);
  const fragmentShader = compileShader(
    gl,
    gl.FRAGMENT_SHADER,
    fragmentShaderSource
  );

  // initializing the program
  const program = createProgram(gl, vertexShader, fragmentShader);
  currentProgram = program; // Store for animation

  const positionAttributeLocation = gl.getAttribLocation(program, "position");
  const kernelUniformLocation = gl.getUniformLocation(program, 'u_kernel');
  const kernelSizeLocation = gl.getUniformLocation(program, 'u_kernelSize');
  const imageSizeLocation = gl.getUniformLocation(program, "imageSize");

  // Pad kernel to maxKernelSize x maxKernelSize layout
  const maxSize = 20;
  const paddedKernel = new Float32Array(maxSize * maxSize);
  
  // Copy kernel values into the padded array with proper 2D layout
  for (let i = 0; i < kernelSize; i++) {
    for (let j = 0; j < kernelSize; j++) {
      // Map from source kernel to padded kernel with maxSize stride
      paddedKernel[i * maxSize + j] = kernel[i * kernelSize + j];
    }
  }

  // binding the position buffer to positionBuffer
  const positionBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);

  // Define the vertices for two triangles covering the canvas
  const positions = new Float32Array([
    -1, -1,  // bottom left
    1, -1,  // bottom right
    -1, 1,  // top left
    -1, 1,  // top left
    1, -1,  // bottom right
    1, 1   // top right
  ]);
  gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);

  // using the program defined above
  gl.useProgram(program);

  // enabling the position attribute
  gl.enableVertexAttribArray(positionAttributeLocation);

  // telling positionAttributeLocation how to retrieve data out of positionBuffer
  gl.vertexAttribPointer(positionAttributeLocation, 2, gl.FLOAT, false, 0, 0);

  // Set uniforms
  gl.uniform1fv(kernelUniformLocation, paddedKernel);
  gl.uniform1i(kernelSizeLocation, kernelSize);
  gl.uniform2f(imageSizeLocation, canvas.width, canvas.height);

  // loading the original image as a texture
  const texture = gl.createTexture();
  texture.image = new Image();
  // setting the anonymous mode
  // Learn more about it here:
  // https://developer.mozilla.org/en-US/docs/Web/API/HTMLImageElement/crossOrigin
  texture.image.crossOrigin = "";
  texture.image.src = originalImage.src;

  const startTime = performance.now();

  texture.image.onload = function () {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    // setting the parameters to be able to render any image,
    // regardless of its size
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);

    // loading the original image as a texture
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      texture.image
    );
    
    currentTexture = texture; // Store for animation
    
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // Report timing after draw call
    const duration = performance.now() - startTime;
    reportRenderTime(duration);
  };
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

  // Rotate the kernel
  const rotatedKernel = rotateKernel(baseKernel, rotationAngle);
  const kernelSize = Math.sqrt(rotatedKernel.length);
  
  // Pad kernel to maxKernelSize x maxKernelSize layout
  const maxSize = 20;
  const paddedKernel = new Float32Array(maxSize * maxSize);
  
  for (let i = 0; i < kernelSize; i++) {
    for (let j = 0; j < kernelSize; j++) {
      paddedKernel[i * maxSize + j] = rotatedKernel[i * kernelSize + j];
    }
  }

  // Re-render with rotated kernel
  const gl = glContext;
  gl.useProgram(currentProgram);
  
  // Update kernel uniform
  const kernelUniformLocation = gl.getUniformLocation(currentProgram, 'u_kernel');
  gl.uniform1fv(kernelUniformLocation, paddedKernel);
  
  // Clear and redraw
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
  
  // Update kernel visualization
  visualizeKernel(rotatedKernel, currentSelection);

  // Continue animation
  animationFrameId = requestAnimationFrame(animate);
}

// Animation controls
document.getElementById('start-rotation').addEventListener('click', function() {
  if (!isAnimating) {
    isAnimating = true;
    this.textContent = 'Stop Rotation';
    animate();
  } else {
    isAnimating = false;
    this.textContent = 'Start Rotation';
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
  
  // Apply unrotated kernel
  const kernel = rotateKernel(baseKernel, 0);
  filterImage(canvas, originalImage, kernel);
  visualizeKernel(kernel, currentSelection);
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
    // logging the error message on failure
    console.error(gl.getShaderInfoLog(shader));
    console.error(shader);
    console.error(gl.COMPILE_STATUS);

    gl.deleteShader(shader);
  }

  return shader;
}

function createProgram(gl, vertexShader, fragmentShader) {
  const program = gl.createProgram();
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);

  const outcome = gl.getProgramParameter(program, gl.LINK_STATUS);
  if (outcome === false) {
    // logging the error message on failure
    console.error(gl.getProgramInfoLog(program));

    gl.deleteProgram(program);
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

// Handle kernel image upload
const kernelUpload = document.getElementById('kernel-upload');
const uploadStatus = document.getElementById('upload-status');

kernelUpload.addEventListener('change', function(e) {
  const file = e.target.files[0];
  if (!file) return;
  
  uploadStatus.textContent = 'Processing...';
  
  const img = new Image();
  img.onload = function() {
    const targetSize = parseInt(kernelSizeSlider.value);
    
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
    
    // Convert to grayscale kernel (average RGB values)
    const kernel = [];
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i];
      const g = pixels[i + 1];
      const b = pixels[i + 2];
      const gray = (r + g + b) / 3;
      // Normalize to 0-1 range
      kernel.push(gray / 255);
    }
    
    // Normalize the kernel
    const normalizedKernel = normalizeKernel(kernel);
    console.log(normalizedKernel);
    // Add to filters
    const customFilterName = `Custom: ${file.name.substring(0, 20)}`;
    filters[customFilterName] = normalizedKernel;
    
    // Add to select dropdown
    const option = document.createElement("option");
    option.value = customFilterName;
    option.textContent = customFilterName;
    select.appendChild(option);
    
    // Select and apply the new filter
    select.value = customFilterName;
    currentSelection = customFilterName;
    baseKernel = normalizedKernel; // Update base kernel
    const rotatedKernel = rotateKernel(baseKernel, rotationAngle);
    filterImage(canvas, originalImage, rotatedKernel);
    visualizeKernel(rotatedKernel, currentSelection);
    
    uploadStatus.textContent = `✓ Loaded ${targetSize}×${targetSize} kernel from ${file.name}`;
    uploadStatus.style.color = 'green';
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

const initialKernel = rotateKernel(baseKernel, rotationAngle);
filterImage(canvas, originalImage, initialKernel);
// initializing the kernel visualization
visualizeKernel(initialKernel, currentSelection);

// Start animation automatically
isAnimating = true;
document.getElementById('start-rotation').textContent = 'Stop Rotation';
animate();

