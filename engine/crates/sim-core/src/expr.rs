use evalexpr::{
    build_operator_tree, ContextWithMutableFunctions, ContextWithMutableVariables, Function,
    HashMapContext, Node, Value,
};

use crate::config::ExpressionsConfig;

/// Precompiled safe expression overrides using `evalexpr`.
/// Each slot has its own context holding only its own variables, so an
/// expression can never read a stale variable belonging to another slot.
pub struct CompiledExpressions {
    rho_h: Option<(Node, HashMapContext)>,
    thrust_w: Option<(Node, HashMapContext)>,
    drag_v: Option<(Node, HashMapContext)>,
    power_t_rho: Option<(Node, HashMapContext)>,
}

impl CompiledExpressions {
    pub fn compile(cfg: &ExpressionsConfig) -> Result<Self, String> {
        let rho_h = compile_slot("expressions.rho_h", &cfg.rho_h, &[("h", 0.0)])?;
        let thrust_w = compile_slot("expressions.thrust_w", &cfg.thrust_w, &[("w", 400.0)])?;
        let drag_v = compile_slot("expressions.drag_v", &cfg.drag_v, &[("v", 5.0)])?;
        let power_t_rho = compile_slot(
            "expressions.power_t_rho",
            &cfg.power_t_rho,
            &[("T", 20.0), ("rho", 1.225)],
        )?;

        Ok(Self {
            rho_h,
            thrust_w,
            drag_v,
            power_t_rho,
        })
    }

    pub fn has_rho_h(&self) -> bool {
        self.rho_h.is_some()
    }

    pub fn has_thrust_w(&self) -> bool {
        self.thrust_w.is_some()
    }

    pub fn has_drag_v(&self) -> bool {
        self.drag_v.is_some()
    }

    pub fn has_power_t_rho(&self) -> bool {
        self.power_t_rho.is_some()
    }

    pub fn eval_rho_h(&mut self, h: f64) -> Option<f64> {
        let (node, ctx) = self.rho_h.as_mut()?;
        let _ = ctx.set_value("h".into(), Value::Float(h));
        eval_finite(node, ctx)
    }

    pub fn eval_thrust_w(&mut self, w: f64) -> Option<f64> {
        let (node, ctx) = self.thrust_w.as_mut()?;
        let _ = ctx.set_value("w".into(), Value::Float(w));
        eval_finite(node, ctx)
    }

    pub fn eval_drag_v(&mut self, v: f64) -> Option<f64> {
        let (node, ctx) = self.drag_v.as_mut()?;
        let _ = ctx.set_value("v".into(), Value::Float(v));
        eval_finite(node, ctx)
    }

    pub fn eval_power_t_rho(&mut self, thrust_n: f64, rho: f64) -> Option<f64> {
        let (node, ctx) = self.power_t_rho.as_mut()?;
        let _ = ctx.set_value("T".into(), Value::Float(thrust_n));
        let _ = ctx.set_value("rho".into(), Value::Float(rho));
        eval_finite(node, ctx)
    }
}

fn build_base_context() -> HashMapContext {
    let mut ctx = HashMapContext::new();
    let _ = ctx.set_function(
        "exp".into(),
        Function::new(|arg| Ok(Value::Float(arg.as_number()?.exp()))),
    );
    let _ = ctx.set_function(
        "sqrt".into(),
        Function::new(|arg| Ok(Value::Float(arg.as_number()?.sqrt()))),
    );
    let _ = ctx.set_function(
        "abs".into(),
        Function::new(|arg| Ok(Value::Float(arg.as_number()?.abs()))),
    );
    let _ = ctx.set_function(
        "sin".into(),
        Function::new(|arg| Ok(Value::Float(arg.as_number()?.sin()))),
    );
    let _ = ctx.set_function(
        "cos".into(),
        Function::new(|arg| Ok(Value::Float(arg.as_number()?.cos()))),
    );
    let _ = ctx.set_function(
        "ln".into(),
        Function::new(|arg| Ok(Value::Float(arg.as_number()?.ln()))),
    );
    let _ = ctx.set_function(
        "pow".into(),
        Function::new(|arg| match arg {
            Value::Tuple(args) if args.len() == 2 => {
                let base = args[0].as_number()?;
                let exp = args[1].as_number()?;
                Ok(Value::Float(base.powf(exp)))
            }
            _ => Err(evalexpr::EvalexprError::CustomMessage(
                "pow expects 2 numeric arguments".to_string(),
            )),
        }),
    );
    ctx
}

fn compile_slot(
    slot_name: &str,
    src: &str,
    sample_vars: &[(&str, f64)],
) -> Result<Option<(Node, HashMapContext)>, String> {
    let mut ctx = build_base_context();
    let trimmed = src.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }

    let node = build_operator_tree(trimmed)
        .map_err(|e| format!("Invalid expression in {slot_name}: {e}"))?;

    for &(k, v) in sample_vars {
        ctx.set_value(k.into(), Value::Float(v))
            .map_err(|e| format!("Failed setting variable {k} for {slot_name}: {e}"))?;
    }

    let val = node
        .eval_with_context(&ctx)
        .map_err(|e| format!("Invalid expression in {slot_name}: {e}"))?;
    let num = val
        .as_number()
        .map_err(|e| format!("Expression in {slot_name} must return a number: {e}"))?;
    if !num.is_finite() {
        return Err(format!(
            "Expression in {slot_name} evaluated to non-finite number"
        ));
    }

    Ok(Some((node, ctx)))
}

fn eval_finite(node: &Node, ctx: &HashMapContext) -> Option<f64> {
    let val = node.eval_with_context(ctx).ok()?;
    let num = val.as_number().ok()?;
    if num.is_finite() {
        Some(num)
    } else {
        None
    }
}
