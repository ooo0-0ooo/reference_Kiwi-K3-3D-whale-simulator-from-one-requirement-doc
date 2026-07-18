import{g as o}from"./BabylonGame-DbERLHH_.js";import"./index-DHYwuZ9X.js";import"./BreathSystem-CoD6M7xw.js";const r="oitFinalSimpleBlendPixelShader",t=`var uFrontColor: texture_2d<f32>;@fragment
fn main(input: FragmentInputs)->FragmentOutputs {var fragCoord: vec2i=vec2i(fragmentInputs.position.xy);var frontColor: vec4f=textureLoad(uFrontColor,fragCoord,0);fragmentOutputs.color=frontColor;}
`;o.ShadersStoreWGSL[r]||(o.ShadersStoreWGSL[r]=t);const i={name:r,shader:t};export{i as oitFinalSimpleBlendPixelShaderWGSL};
